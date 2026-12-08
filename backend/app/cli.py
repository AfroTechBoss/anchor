"""Administrative commands. Usage: python -m app.cli create-admin --email you@example.org [--name "Full Name"]"""

import argparse
import getpass
import sys

from sqlalchemy import select

from app.core.db import SessionLocal
from app.main import seed_roles
from app.models import Role, RoleName, User
from app.security import hash_password


def create_admin(email: str, name: str | None) -> int:
    password = getpass.getpass("Password (min 12 chars): ")
    if len(password) < 12 or password != getpass.getpass("Repeat password: "):
        print("Passwords must match and be at least 12 characters.", file=sys.stderr)
        return 1
    seed_roles()
    with SessionLocal() as db:
        if db.scalar(select(User).where(User.email == email.lower())):
            print("A user with that email already exists.", file=sys.stderr)
            return 1
        role = db.scalar(select(Role).where(Role.name == RoleName.SUPER_ADMIN.value))
        db.add(User(email=email.lower(), full_name=name, password_hash=hash_password(password), roles=[role]))
        db.commit()
    print(f"Created super_admin {email.lower()}")
    return 0


def main() -> int:
    p = argparse.ArgumentParser(prog="python -m app.cli")
    sub = p.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("create-admin")
    c.add_argument("--email", required=True)
    c.add_argument("--name")
    args = p.parse_args()
    return create_admin(args.email, args.name)


if __name__ == "__main__":
    raise SystemExit(main())
