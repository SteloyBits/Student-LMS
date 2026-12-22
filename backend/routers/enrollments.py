from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlmodel import Session, select

try:
    from backend.database import get_db
    from backend.models import Course, Enrollment, Material, Progress, User, UserRole
    from backend.routers.auth import get_current_user, get_user_role
    from backend.routers.reviews import get_course_rating_stats
    from backend.schemas.learning import (
        EnrolledCourseOut,
        EnrollmentCreate,
        EnrollmentOut,
    )
except ModuleNotFoundError as exc:
    if exc.name != "backend" and not (exc.name or "").startswith("backend."):
        raise
    from database import get_db
    from models import Course, Enrollment, Material, Progress, User, UserRole
    from routers.auth import get_current_user, get_user_role
    from routers.reviews import get_course_rating_stats
    from schemas.learning import (
        EnrolledCourseOut,
        EnrollmentCreate,
        EnrollmentOut,
    )

router = APIRouter(tags=["Enrollments"])


def _assert_self_or_admin(db: Session, current_user: User, target_user_id: int) -> None:
    if current_user.id == target_user_id:
        return
    if get_user_role(db, current_user.id) == UserRole.ADMIN:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="You can only manage your own enrollments.",
    )


def _calculate_course_percent(db: Session, user_id: int, course_id: int) -> int:
    materials = db.exec(select(Material).where(Material.course_id == course_id)).all()
    total = len(materials)
    if total == 0:
        return 0

    material_ids = {m.id for m in materials if m.id is not None}
    completed = db.exec(
        select(Progress).where(
            Progress.user_id == user_id,
            Progress.course_id == course_id,
            Progress.is_completed == True,  # noqa: E712
        )
    ).all()
    completed_count = sum(1 for row in completed if row.material_id in material_ids)
    return min(100, round((completed_count / total) * 100))


@router.get("/enrollments", response_model=list[EnrollmentOut])
@router.get("/enrollments/", response_model=list[EnrollmentOut], include_in_schema=False)
def list_enrollments(
    user_id: Optional[int] = None,
    course_id: Optional[int] = None,
    db: Session = Depends(get_db),
):
    statement = select(Enrollment)
    if user_id is not None:
        statement = statement.where(Enrollment.user_id == user_id)
    if course_id is not None:
        statement = statement.where(Enrollment.course_id == course_id)
    return db.exec(statement).all()


@router.get("/users/{user_id}/enrollments", response_model=list[EnrolledCourseOut])
@router.get(
    "/enrollments/user/{user_id}",
    response_model=list[EnrolledCourseOut],
    include_in_schema=False,
)
def get_user_enrollments(user_id: int, db: Session = Depends(get_db)):
    if not db.get(User, user_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    enrollments = db.exec(select(Enrollment).where(Enrollment.user_id == user_id)).all()
    courses_by_id: dict[int, Course] = {}
    for enrollment in enrollments:
        course = db.get(Course, enrollment.course_id)
        if course and course.id is not None:
            courses_by_id[course.id] = course

    instructor_ids = {
        c.instructor_id for c in courses_by_id.values() if c.instructor_id is not None
    }
    instructors = (
        db.exec(select(User).where(User.id.in_(instructor_ids))).all()
        if instructor_ids
        else []
    )
    instructor_map = {u.id: u.full_name for u in instructors if u.id is not None}
    rating_stats = get_course_rating_stats(db, courses_by_id.keys())

    results: list[EnrolledCourseOut] = []
    for enrollment in enrollments:
        course = courses_by_id.get(enrollment.course_id)
        if not course:
            continue
        course_data = EnrolledCourseOut.model_validate(course)
        course_data.instructor_name = instructor_map.get(course.instructor_id)
        avg_rating, rev_count = rating_stats.get(course.id, (0.0, 0))
        course_data.average_rating = avg_rating
        course_data.review_count = rev_count
        course_data.percent = _calculate_course_percent(db, user_id, course.id)
        course_data.enrolled_at = enrollment.enrolled_at
        results.append(course_data)

    return results


@router.get("/courses/{course_id}/enrollments", response_model=list[EnrollmentOut])
@router.get(
    "/enrollments/course/{course_id}",
    response_model=list[EnrollmentOut],
    include_in_schema=False,
)
def get_course_enrollments(course_id: int, db: Session = Depends(get_db)):
    if not db.get(Course, course_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")

    return db.exec(select(Enrollment).where(Enrollment.course_id == course_id)).all()


@router.post("/enrollments", response_model=EnrollmentOut, status_code=status.HTTP_201_CREATED)
@router.post(
    "/enrollments/",
    response_model=EnrollmentOut,
    status_code=status.HTTP_201_CREATED,
    include_in_schema=False,
)
def enroll_user(
    payload: EnrollmentCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _assert_self_or_admin(db, current_user, payload.user_id)

    if not db.get(User, payload.user_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    if not db.get(Course, payload.course_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")

    existing = db.exec(
        select(Enrollment).where(
            Enrollment.user_id == payload.user_id,
            Enrollment.course_id == payload.course_id,
        )
    ).first()
    if existing:
        return existing

    enrollment = Enrollment(user_id=payload.user_id, course_id=payload.course_id)
    db.add(enrollment)
    db.commit()
    db.refresh(enrollment)
    return enrollment


@router.delete(
    "/users/{user_id}/enrollments/{course_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
@router.delete(
    "/enrollments/user/{user_id}/course/{course_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    include_in_schema=False,
)
def unenroll_user(
    user_id: int,
    course_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _assert_self_or_admin(db, current_user, user_id)

    enrollment = db.exec(
        select(Enrollment).where(
            Enrollment.user_id == user_id,
            Enrollment.course_id == course_id,
        )
    ).first()
    if not enrollment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Enrollment not found")

    for row in db.exec(
        select(Progress).where(Progress.user_id == user_id, Progress.course_id == course_id)
    ).all():
        db.delete(row)

    db.delete(enrollment)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/enrollments/{enrollment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_enrollment_by_id(
    enrollment_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    enrollment = db.get(Enrollment, enrollment_id)
    if not enrollment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Enrollment not found")

    _assert_self_or_admin(db, current_user, enrollment.user_id)

    for row in db.exec(
        select(Progress).where(
            Progress.user_id == enrollment.user_id,
            Progress.course_id == enrollment.course_id,
        )
    ).all():
        db.delete(row)

    db.delete(enrollment)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
