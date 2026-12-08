import uuid

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import WRITE_ROLES, require_roles
from app.api.routes.auth import roles_by_name, user_out
from app.core.db import get_db
from app.core.errors import AppError
from app.models import RoleName, User
from app.schemas import UserCreate, UserOut, UserUpdate
from app.security import hash_password
from app.services import audit

router = APIRouter(prefix="/users", tags=["users"])

admin_only = require_roles(RoleName.SUPER_ADMIN)


@router.get("", response_model=list[UserOut])
def list_users(user: User = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)):
    # Investigators need the directory to assign colleagues; only admins can change it.
    return [user_out(u) for u in db.scalars(select(User).order_by(User.email))]


@router.post("", response_model=UserOut, status_code=201)
def create_user(body: UserCreate, request: Request, admin: User = Depends(admin_only), db: Session = Depends(get_db)):
    email = body.email.lower()
    if db.scalar(select(func.count()).select_from(User).where(User.email == email)):
        raise AppError(409, "An account with this email already exists")
    u = User(email=email, full_name=body.full_name, password_hash=hash_password(body.password))
    u.roles = roles_by_name(db, body.roles)
    db.add(u)
    db.flush()
    audit.record(db, "user.created", request=request, user=admin, data={"user_id": u.id, "roles": body.roles})
    db.commit()
    return user_out(u)


@router.patch("/{user_id}", response_model=UserOut)
def update_user(
    user_id: uuid.UUID, body: UserUpdate, request: Request,
    admin: User = Depends(admin_only), db: Session = Depends(get_db),
):
    u = db.get(User, user_id)
    if u is None:
        raise AppError(404, "User not found")
    changes: dict = {}
    if body.full_name is not None:
        u.full_name = body.full_name
        changes["full_name"] = True
    if body.roles is not None:
        if u.id == admin.id and RoleName.SUPER_ADMIN.value not in body.roles:
            raise AppError(400, "You cannot remove your own super_admin role")
        u.roles = roles_by_name(db, body.roles)
        changes["roles"] = body.roles
    if body.is_active is not None:
        if u.id == admin.id and not body.is_active:
            raise AppError(400, "You cannot deactivate your own account")
        u.is_active = body.is_active
        changes["is_active"] = body.is_active
    if body.password is not None:
        u.password_hash = hash_password(body.password)
        changes["password_reset"] = True
    if {"roles", "is_active", "password_reset"} & changes.keys():
        u.token_version = (u.token_version or 0) + 1  # force re-authentication
    audit.record(db, "user.updated", request=request, user=admin, data={"user_id": u.id, **changes})
    db.commit()
    return user_out(u)
