from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field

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


class ReviewCreate(BaseModel):
    rating: int = Field(..., ge=1, le=5)
    comment: Optional[str] = Field(default=None, max_length=600)


class ReviewOut(BaseModel):
    id: int
    course_id: int
    user_id: int
    reviewer_name: str = "Learner"
    rating: int
    comment: Optional[str] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class CourseReviewSummary(BaseModel):
    course_id: int
    average_rating: float = 0.0
    review_count: int = 0
    rating_distribution: dict[int, int] = Field(
        default_factory=lambda: {5: 0, 4: 0, 3: 0, 2: 0, 1: 0}
    )
    reviews: list[ReviewOut] = Field(default_factory=list)
