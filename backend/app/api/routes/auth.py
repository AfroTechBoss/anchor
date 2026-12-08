from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import _as_utc, current_user
from app.core.config import get_settings
from app.core.db import get_db
from app.core.errors import AppError
from app.models import Role, RoleName, User
from app.schemas import LoginRequest, RegisterRequest, TokenResponse, UserOut
from app.security import create_access_token, hash_password, verify_password
from app.services import audit
from app.services.ratelimit import key_for, login_limiter

router = APIRouter(prefix="/auth", tags=["auth"])


def user_out(user: User) -> UserOut:
    return UserOut(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        is_active=user.is_active,
        roles=sorted(user.role_names),
        created_at=user.created_at,
    )


def roles_by_name(db: Session, names: list[str]) -> list[Role]:
    valid = {r.value for r in RoleName}
    unknown = set(names) - valid
    if unknown:
        raise AppError(422, f"Unknown role(s): {', '.join(sorted(unknown))}")
    roles = list(db.scalars(select(Role).where(Role.name.in_(names))))
    if len(roles) != len(set(names)):
        raise AppError(500, "Roles are not seeded")
    return roles


@router.post("/register", response_model=UserOut, status_code=201)
def register(body: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    if not get_settings().ALLOW_REGISTRATION:
        raise AppError(403, "Self-registration is disabled", code="REGISTRATION_DISABLED")
    login_limiter.hit(key_for(request, "register"))
    email = body.email.lower()
    if db.scalar(select(func.count()).select_from(User).where(User.email == email)):
        raise AppError(409, "An account with this email already exists")
    # Self-registered accounts get the least-privileged console role; an admin can elevate them.
    user = User(email=email, full_name=body.full_name, password_hash=hash_password(body.password))
    user.roles = roles_by_name(db, [RoleName.ANALYST.value])
    db.add(user)
    db.flush()
    audit.record(db, "auth.registered", request=request, user=user)
    db.commit()
    return user_out(user)


@router.post("/login", response_model=TokenResponse)
def login(body: LoginRequest, request: Request, db: Session = Depends(get_db)):
    s = get_settings()
    login_limiter.hit(key_for(request, "login"))
    email = body.email.lower()
    user = db.scalars(select(User).where(User.email == email)).first()
    now = datetime.now(timezone.utc)

    if user and user.locked_until and _as_utc(user.locked_until) > now:
        verify_password(body.password, None)  # keep timing uniform
        audit.record(db, "auth.login_locked", request=request, actor_type="user", actor_label=email)
        db.commit()
        raise AppError(423, "Account temporarily locked after repeated failed sign-ins. Try again later.")

    ok = verify_password(body.password, user.password_hash if user else None)
    if not ok or user is None or not user.is_active:
        if user is not None:
            user.failed_login_count = (user.failed_login_count or 0) + 1
            if user.failed_login_count >= s.LOGIN_MAX_FAILURES:
                user.locked_until = now + timedelta(seconds=s.LOGIN_LOCKOUT_SECONDS)
                user.failed_login_count = 0
        audit.record(
            db, "auth.login_failed", request=request, actor_type="user", actor_label=email,
            data={"known_account": user is not None},
        )
        db.commit()
        raise AppError(401, "Invalid email or password", code="INVALID_CREDENTIALS")

    user.failed_login_count = 0
    user.locked_until = None
    user.last_login_at = now
    token, expires_in = create_access_token(user.id, user.token_version)
    audit.record(db, "auth.login", request=request, user=user)
    db.commit()
    return TokenResponse(access_token=token, expires_in=expires_in)


@router.post("/logout", status_code=204)
def logout(request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)):
    # Revokes every outstanding token for this user, not only the one presented.
    user.token_version = (user.token_version or 0) + 1
    audit.record(db, "auth.logout", request=request, user=user)
    db.commit()


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return user_out(user)
