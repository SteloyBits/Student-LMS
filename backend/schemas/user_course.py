from datetime import datetime
from typing import Optional

from pydantic import AliasChoices, BaseModel, ConfigDict, EmailStr, Field

try:
    from backend.models import MaterialType, UserRole
except ImportError:
    from models import MaterialType, UserRole


class UserCreate(BaseModel):
    full_name: str = Field(..., min_length=1, max_length=150)
    email: EmailStr
    password: str = Field(..., min_length=6, max_length=128)


class UserLogin(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1)


class UserRoleUpdate(BaseModel):
    role: UserRole


class UserUpdate(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    email: Optional[EmailStr] = None


class UserOut(BaseModel):
    id: int
    full_name: str
    email: EmailStr
    role: UserRole = UserRole.USER
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class CourseBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=150)
    category: Optional[str] = Field(default=None, max_length=50)
    description: str = Field(..., min_length=1, max_length=250)
    instructor_id: Optional[int] = None


class CourseCreate(CourseBase):
    instructor_id: Optional[int] = None


class CourseUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=150)
    category: Optional[str] = Field(default=None, max_length=50)
    description: Optional[str] = Field(default=None, min_length=1, max_length=250)
    instructor_id: Optional[int] = None


class CourseAssignInstructor(BaseModel):
    instructor_id: int


class CourseOut(CourseBase):
    id: int
    instructor_name: Optional[str] = None
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class MaterialBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=150)
    material_type: MaterialType
    resource_url: str = Field(
        ...,
        min_length=1,
        max_length=500,
        validation_alias=AliasChoices("resource_url", "material_url", "url"),
    )

    model_config = ConfigDict(from_attributes=True, populate_by_name=True)


class MaterialCreate(MaterialBase):
    pass


class MaterialOut(MaterialBase):
    id: int
    course_id: int
    resource_url: str = ""
    is_locked: bool = False
    created_at: Optional[datetime] = None


class MaterialUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=150)
    material_type: Optional[MaterialType] = None
    resource_url: Optional[str] = Field(
        default=None,
        min_length=1,
        max_length=500,
        validation_alias=AliasChoices("resource_url", "material_url", "url"),
    )

    model_config = ConfigDict(from_attributes=True, populate_by_name=True)
