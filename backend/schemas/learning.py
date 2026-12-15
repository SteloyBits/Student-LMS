from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict

try:
    from backend.schemas.user_course import CourseOut
except ModuleNotFoundError as exc:
    if exc.name != "backend" and not (exc.name or "").startswith("backend."):
        raise
    from schemas.user_course import CourseOut


class EnrollmentCreate(BaseModel):
    user_id: int
    course_id: int


class EnrollmentOut(BaseModel):
    id: int
    user_id: int
    course_id: int
    enrolled_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class EnrolledCourseOut(CourseOut):
    percent: int = 0
    enrolled_at: Optional[datetime] = None


class ProgressCreate(BaseModel):
    user_id: int
    course_id: int
    material_id: int
    is_completed: bool = True


class ProgressUpdate(BaseModel):
    user_id: int
    is_completed: bool


class ProgressOut(BaseModel):
    id: int
    user_id: int
    course_id: int
    material_id: int
    is_completed: bool
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)
