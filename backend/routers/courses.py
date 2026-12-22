from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import or_
from sqlmodel import Session, select

try:
    from backend.database import get_db
    from backend.models import Course, Enrollment, Material, Progress, Review, User, UserRole
    from backend.routers.auth import get_user_role, require_roles
    from backend.routers.reviews import ensure_reviews_table, get_course_rating_stats
    from backend.schemas.user_course import (
        CourseAssignInstructor,
        CourseCreate,
        CourseOut,
        CourseUpdate,
    )
except ModuleNotFoundError as exc:
    if exc.name != "backend" and not (exc.name or "").startswith("backend."):
        raise
    from database import get_db
    from models import Course, Enrollment, Material, Progress, Review, User, UserRole
    from routers.auth import get_user_role, require_roles
    from routers.reviews import ensure_reviews_table, get_course_rating_stats
    from schemas.user_course import (
        CourseAssignInstructor,
        CourseCreate,
        CourseOut,
        CourseUpdate,
    )

router = APIRouter(prefix="/courses", tags=["Courses"])


def _serialize_course(
    db: Session,
    course: Course,
    instructor_map: Optional[dict[int, str]] = None,
    rating_stats: Optional[dict[int, tuple[float, int]]] = None,
) -> CourseOut:
    data = CourseOut.model_validate(course)
    if instructor_map is not None:
        data.instructor_name = instructor_map.get(course.instructor_id)
    elif course.instructor_id is not None:
        instructor = db.get(User, course.instructor_id)
        data.instructor_name = instructor.full_name if instructor else None

    stats = (
        rating_stats
        if rating_stats is not None
        else (get_course_rating_stats(db, [course.id]) if course.id is not None else {})
    )
    avg_rating, rev_count = stats.get(course.id, (0.0, 0))
    data.average_rating = avg_rating
    data.review_count = rev_count
    return data


def _serialize_courses(db: Session, courses: list[Course]) -> list[CourseOut]:
    if not courses:
        return []
    instructor_ids = {c.instructor_id for c in courses if c.instructor_id is not None}
    instructors = (
        db.exec(select(User).where(User.id.in_(instructor_ids))).all()
        if instructor_ids
        else []
    )
    instructor_map = {u.id: u.full_name for u in instructors if u.id is not None}
    rating_stats = get_course_rating_stats(
        db, [c.id for c in courses if c.id is not None]
    )
    return [_serialize_course(db, c, instructor_map, rating_stats) for c in courses]


def _assert_can_manage_course(db: Session, current_user: User, course: Course) -> None:
    role = get_user_role(db, current_user.id)
    if role == UserRole.ADMIN:
        return
    if role == UserRole.INSTRUCTOR and course.instructor_id == current_user.id:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Instructors can only modify or delete their own courses.",
    )


@router.get("", response_model=list[CourseOut])
@router.get("/", response_model=list[CourseOut], include_in_schema=False)
def get_all_courses(
    category: Optional[str] = None,
    instructor_id: Optional[int] = None,
    search: Optional[str] = None,
    db: Session = Depends(get_db),
):
    statement = select(Course)
    if category:
        statement = statement.where(Course.category == category)
    if instructor_id is not None:
        statement = statement.where(Course.instructor_id == instructor_id)
    if search:
        term = f"%{search.strip()}%"
        statement = statement.where(
            or_(
                Course.title.ilike(term),
                Course.category.ilike(term),
                Course.description.ilike(term),
            )
        )
    courses = db.exec(statement).all()
    return _serialize_courses(db, courses)


@router.post("", response_model=CourseOut, status_code=status.HTTP_201_CREATED)
@router.post("/", response_model=CourseOut, status_code=status.HTTP_201_CREATED, include_in_schema=False)
@router.post(
    "/create",
    response_model=CourseOut,
    status_code=status.HTTP_201_CREATED,
    include_in_schema=False,
)
def create_course(
    payload: CourseCreate,
    current_user: User = Depends(require_roles(UserRole.INSTRUCTOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    role = get_user_role(db, current_user.id)
    if role == UserRole.ADMIN and payload.instructor_id is not None:
        target_instructor_id = payload.instructor_id
    else:
        target_instructor_id = current_user.id

    instructor = db.get(User, target_instructor_id)
    if not instructor:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Instructor not found",
        )

    new_course = Course(
        title=payload.title,
        category=payload.category,
        description=payload.description,
        instructor_id=target_instructor_id,
    )
    db.add(new_course)
    db.commit()
    db.refresh(new_course)
    return _serialize_course(db, new_course, {instructor.id: instructor.full_name})


@router.get("/{course_id}", response_model=CourseOut)
def get_course(course_id: int, db: Session = Depends(get_db)):
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found",
        )
    return _serialize_course(db, course)


@router.patch("/{course_id}/assign", response_model=CourseOut)
def assign_course_instructor(
    course_id: int,
    payload: CourseAssignInstructor,
    _admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found",
        )

    target_user = db.get(User, payload.instructor_id)
    if not target_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Instructor user not found",
        )

    target_role = get_user_role(db, target_user.id)
    if target_role != UserRole.INSTRUCTOR:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Courses can only be assigned to users with the instructor role.",
        )

    course.instructor_id = target_user.id
    db.add(course)
    db.commit()
    db.refresh(course)
    return _serialize_course(db, course, {target_user.id: target_user.full_name})


@router.put("/{course_id}", response_model=CourseOut)
def update_course(
    course_id: int,
    payload: CourseUpdate,
    current_user: User = Depends(require_roles(UserRole.INSTRUCTOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found",
        )

    _assert_can_manage_course(db, current_user, course)

    updates = payload.model_dump(exclude_unset=True)
    if "instructor_id" in updates and updates["instructor_id"] is not None:
        role = get_user_role(db, current_user.id)
        if role != UserRole.ADMIN and updates["instructor_id"] != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only administrators can reassign course ownership.",
            )
        if not db.get(User, updates["instructor_id"]):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Instructor not found",
            )

    course.sqlmodel_update(updates)
    db.add(course)
    db.commit()
    db.refresh(course)
    return _serialize_course(db, course)


@router.delete("/{course_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_course(
    course_id: int,
    current_user: User = Depends(require_roles(UserRole.INSTRUCTOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found",
        )

    _assert_can_manage_course(db, current_user, course)

    ensure_reviews_table(db)
    for row in db.exec(select(Review).where(Review.course_id == course_id)).all():
        db.delete(row)
    for row in db.exec(select(Progress).where(Progress.course_id == course_id)).all():
        db.delete(row)
    for row in db.exec(select(Enrollment).where(Enrollment.course_id == course_id)).all():
        db.delete(row)
    for row in db.exec(select(Material).where(Material.course_id == course_id)).all():
        db.delete(row)

    db.delete(course)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
