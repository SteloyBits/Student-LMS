try:
    from backend.schemas.user_course import (
        CourseBase,
        CourseCreate,
        CourseOut,
        CourseUpdate,
        UserCreate,
        UserLogin,
        UserOut,
    )
except ImportError:
    from schemas.user_course import (
        CourseBase,
        CourseCreate,
        CourseOut,
        CourseUpdate,
        UserCreate,
        UserLogin,
        UserOut,
    )

__all__ = [
    "UserCreate",
    "UserLogin",
    "UserOut",
    "CourseBase",
    "CourseCreate",
    "CourseUpdate",
    "CourseOut",
]
