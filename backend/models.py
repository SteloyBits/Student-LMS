from datetime import datetime
from enum import Enum as PyEnum
from typing import Optional

from sqlalchemy import Column, Enum as SAEnum, String, TIMESTAMP, func
from sqlmodel import Field, SQLModel


class UserRole(str, PyEnum):
    USER = "user"
    INSTRUCTOR = "instructor"
    ADMIN = "admin"


class MaterialType(str, PyEnum):
    DOCUMENT = "Document"
    VIDEO = "Video"
    QUIZ = "Quiz"
    ASSIGNMENT = "Assignment"


class User(SQLModel, table=True):
    __tablename__ = "users"

    id: Optional[int] = Field(default=None, primary_key=True, index=True)
    full_name: str = Field(max_length=150, nullable=False)
    email: str = Field(max_length=250, unique=True, index=True, nullable=False)
    hashed_password: str = Field(max_length=250, nullable=False)
    role: UserRole = Field(
        default=UserRole.USER,
        sa_column=Column(String(20), nullable=False, server_default="user"),
    )
    created_at: Optional[datetime] = Field(
        default=None,
        sa_column=Column(
            TIMESTAMP(timezone=True),
            nullable=False,
            server_default=func.now(),
        ),
    )


class Course(SQLModel, table=True):
    __tablename__ = "courses"

    id: Optional[int] = Field(default=None, primary_key=True, index=True)
    title: str = Field(max_length=150, index=True, nullable=False)
    category: Optional[str] = Field(default=None, max_length=50, index=True)
    description: str = Field(max_length=250, nullable=False)
    instructor_id: int = Field(foreign_key="users.id", nullable=False)
    created_at: Optional[datetime] = Field(
        default=None,
        sa_column=Column(TIMESTAMP(timezone=True), server_default=func.now()),
    )


class Material(SQLModel, table=True):
    __tablename__ = "materials"

    id: Optional[int] = Field(default=None, primary_key=True, index=True)
    course_id: int = Field(foreign_key="courses.id", nullable=False)
    title: str = Field(max_length=150, nullable=False)
    material_type: MaterialType = Field(
        sa_column=Column(
            SAEnum(
                MaterialType,
                values_callable=lambda enum_cls: [member.value for member in enum_cls],
                name="material_type_enum",
            ),
            nullable=False,
        )
    )
    resource_url: str = Field(max_length=500, nullable=False)
    created_at: Optional[datetime] = Field(
        default=None,
        sa_column=Column(TIMESTAMP(timezone=True), server_default=func.now()),
    )


class Enrollment(SQLModel, table=True):
    __tablename__ = "enrollments"

    id: Optional[int] = Field(default=None, primary_key=True, index=True)
    user_id: int = Field(foreign_key="users.id", nullable=False)
    course_id: int = Field(foreign_key="courses.id", nullable=False)
    enrolled_at: Optional[datetime] = Field(
        default=None,
        sa_column=Column(TIMESTAMP(timezone=True), server_default=func.now()),
    )


class Progress(SQLModel, table=True):
    __tablename__ = "progress"

    id: Optional[int] = Field(default=None, primary_key=True, index=True)
    user_id: int = Field(foreign_key="users.id", nullable=False)
    course_id: int = Field(foreign_key="courses.id", nullable=False)
    material_id: int = Field(foreign_key="materials.id", nullable=False)
    is_completed: bool = Field(default=False)
    updated_at: Optional[datetime] = Field(
        default=None,
        sa_column=Column(
            TIMESTAMP(timezone=True),
            server_default=func.now(),
            onupdate=func.now(),
        ),
    )


class Review(SQLModel, table=True):
    __tablename__ = "reviews"

    id: Optional[int] = Field(default=None, primary_key=True, index=True)
    course_id: int = Field(foreign_key="courses.id", index=True, nullable=False)
    user_id: int = Field(foreign_key="users.id", index=True, nullable=False)
    rating: int = Field(ge=1, le=5, nullable=False)
    comment: Optional[str] = Field(default=None, max_length=600)
    created_at: Optional[datetime] = Field(
        default=None,
        sa_column=Column(TIMESTAMP(timezone=True), server_default=func.now()),
    )
    updated_at: Optional[datetime] = Field(
        default=None,
        sa_column=Column(
            TIMESTAMP(timezone=True),
            server_default=func.now(),
            onupdate=func.now(),
        ),
    )
