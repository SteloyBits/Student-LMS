from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import or_
from sqlmodel import Session, select

try:
    from backend.database import get_db
    from backend.models import Course, Enrollment, Material, Progress, User, UserRole
    from backend.routers.auth import get_user_role, require_roles
    from backend.schemas.user_course import CourseCreate, CourseOut, CourseUpdate
except ImportError:
    from database import get_db
    from models import Course, Enrollment, Material, Progress, User, UserRole
    from routers.auth import get_user_role, require_roles
    from schemas.user_course import CourseCreate, CourseOut, CourseUpdate

router = APIRouter(prefix="/courses", tags=["Courses"])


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
    return db.exec(statement).all()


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
    return new_course


@router.get("/{course_id}", response_model=CourseOut)
def get_course(course_id: int, db: Session = Depends(get_db)):
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found",
        )
    return course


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
    return course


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

    for row in db.exec(select(Progress).where(Progress.course_id == course_id)).all():
        db.delete(row)
    for row in db.exec(select(Enrollment).where(Enrollment.course_id == course_id)).all():
        db.delete(row)
    for row in db.exec(select(Material).where(Material.course_id == course_id)).all():
        db.delete(row)

    db.delete(course)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
