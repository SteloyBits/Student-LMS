import os
from typing import Optional

import bcrypt
from fastapi import APIRouter, Depends, Header, HTTPException, status
from sqlmodel import Session, select

try:
    from backend.database import get_db
    from backend.models import User, UserRole
    from backend.schemas.user_course import (
        UserCreate,
        UserLogin,
        UserOut,
        UserRoleUpdate,
        UserUpdate,
    )
except ModuleNotFoundError as exc:
    if exc.name != "backend" and not (exc.name or "").startswith("backend."):
        raise
    from database import get_db
    from models import User, UserRole
    from schemas.user_course import (
        UserCreate,
        UserLogin,
        UserOut,
        UserRoleUpdate,
        UserUpdate,
    )

router = APIRouter(prefix="/auth", tags=["Authentication"])


def hash_password(password: str) -> str:
    pw_bytes = password.encode("utf-8")
    if len(pw_bytes) > 72:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Password cannot exceed 72 bytes.",
        )
    return bcrypt.hashpw(pw_bytes, bcrypt.gensalt()).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    if not plain_password or not hashed_password:
        return False
    pw_bytes = plain_password.encode("utf-8")
    if len(pw_bytes) > 72:
        return False
    try:
        return bcrypt.checkpw(
            pw_bytes,
            hashed_password.encode("utf-8"),
        )
    except (ValueError, TypeError):
        return False


def _is_bootstrap_admin(email: str) -> bool:
    raw = ",".join(
        filter(
            None,
            [os.getenv("ADMIN_EMAILS", ""), os.getenv("ADMIN_EMAIL", "")],
        )
    )
    admin_emails = {item.strip().lower() for item in raw.split(",") if item.strip()}
    return email.strip().lower() in admin_emails


def get_user_role(db: Session, user_id: int) -> UserRole:
    """Look up a user's authoritative role status directly from the database."""
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found",
        )
    try:
        return UserRole(user.role)
    except ValueError:
        return UserRole.USER


def get_current_user(
    x_user_id: Optional[int] = Header(default=None, alias="X-User-Id"),
    db: Session = Depends(get_db),
) -> User:
    if x_user_id is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please log in.",
        )
    user = db.get(User, x_user_id)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid user session. Please log in again.",
        )
    return user


def require_roles(*allowed_roles: UserRole):
    def _role_checker(
        current_user: User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ) -> User:
        role = get_user_role(db, current_user.id)
        if role not in allowed_roles:
            allowed_str = ", ".join(r.value for r in allowed_roles)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Insufficient permissions. Required role: {allowed_str}.",
            )
        return current_user

    return _role_checker


@router.post("/register", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def register(payload: UserCreate, db: Session = Depends(get_db)):
    normalized_email = payload.email.strip().lower()

    existing_user = db.exec(select(User).where(User.email == normalized_email)).first()
    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email is already registered",
        )

    assigned_role = (
        UserRole.ADMIN if _is_bootstrap_admin(normalized_email) else UserRole.USER
    )

    new_user = User(
        full_name=payload.full_name.strip(),
        email=normalized_email,
        hashed_password=hash_password(payload.password),
        role=assigned_role,
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)
    return new_user


@router.post("/login", response_model=UserOut, status_code=status.HTTP_200_OK)
def login(payload: UserLogin, db: Session = Depends(get_db)):
    normalized_email = payload.email.strip().lower()

    user = db.exec(select(User).where(User.email == normalized_email)).first()
    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    if _is_bootstrap_admin(normalized_email) and user.role != UserRole.ADMIN:
        user.role = UserRole.ADMIN
        db.add(user)
        db.commit()
        db.refresh(user)

    return user


@router.get("/users", response_model=list[UserOut])
def list_users(
    _admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return db.exec(select(User).order_by(User.id)).all()


@router.get("/users/{user_id}", response_model=UserOut)
def get_user(user_id: int, db: Session = Depends(get_db)):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found",
        )
    return user


@router.patch("/users/{user_id}", response_model=UserOut)
@router.put("/users/{user_id}", response_model=UserOut, include_in_schema=False)
def update_user_profile(
    user_id: int,
    payload: UserUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.id != user_id and get_user_role(db, current_user.id) != UserRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only edit your own profile.",
        )

    target_user = db.get(User, user_id)
    if not target_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found",
        )

    if payload.full_name is not None:
        cleaned_name = payload.full_name.strip()
        if len(cleaned_name) < 2:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Full name must be at least 2 characters.",
            )
        target_user.full_name = cleaned_name

    if payload.email is not None:
        normalized_email = payload.email.strip().lower()
        existing = db.exec(
            select(User).where(User.email == normalized_email, User.id != user_id)
        ).first()
        if existing:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Email is already registered to another account.",
            )
        target_user.email = normalized_email

    db.add(target_user)
    db.commit()
    db.refresh(target_user)
    return target_user


@router.get("/users/{user_id}/role")
def read_user_role(user_id: int, db: Session = Depends(get_db)):
    role = get_user_role(db, user_id)
    return {"user_id": user_id, "role": role.value}


@router.patch("/users/{target_user_id}/role", response_model=UserOut)
def update_user_role(
    target_user_id: int,
    payload: UserRoleUpdate,
    admin_user: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    target_user = db.get(User, target_user_id)
    if not target_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found",
        )

    if (
        target_user.id == admin_user.id
        and payload.role != UserRole.ADMIN
    ):
        other_admins = db.exec(
            select(User).where(User.role == UserRole.ADMIN, User.id != admin_user.id)
        ).all()
        if not other_admins:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot remove admin role from the last remaining administrator.",
            )

    target_user.role = payload.role
    db.add(target_user)
    db.commit()
    db.refresh(target_user)
    return target_user
