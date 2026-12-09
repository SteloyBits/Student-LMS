try:
    from backend.schemas.learning import (
        EnrolledCourseOut,
        EnrollmentCreate,
        EnrollmentOut,
        ProgressCreate,
        ProgressOut,
        ProgressUpdate,
    )
    from backend.schemas.user_course import (
        CourseBase,
        CourseCreate,
        CourseOut,
        CourseUpdate,
        MaterialBase,
        MaterialCreate,
        MaterialOut,
        MaterialUpdate,
        UserCreate,
        UserLogin,
        UserOut,
    )
except ImportError:
    from schemas.learning import (
        EnrolledCourseOut,
        EnrollmentCreate,
        EnrollmentOut,
        ProgressCreate,
        ProgressOut,
        ProgressUpdate,
    )
    from schemas.user_course import (
        CourseBase,
        CourseCreate,
        CourseOut,
        CourseUpdate,
        MaterialBase,
        MaterialCreate,
        MaterialOut,
        MaterialUpdate,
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
    "MaterialBase",
    "MaterialCreate",
    "MaterialUpdate",
    "MaterialOut",
    "EnrollmentCreate",
    "EnrollmentOut",
    "EnrolledCourseOut",
    "ProgressCreate",
    "ProgressUpdate",
    "ProgressOut",
]
