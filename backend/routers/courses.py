from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import or_
from sqlmodel import Session, select

try:
    from backend.database import get_db
    from backend.models import Course, Enrollment, Material, Progress, User
    from backend.schemas.user_course import CourseCreate, CourseOut, CourseUpdate
except ImportError:
    from database import get_db
    from models import Course, Enrollment, Material, Progress, User
    from schemas.user_course import CourseCreate, CourseOut, CourseUpdate

router = APIRouter(prefix="/courses", tags=["Courses"])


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
def create_course(payload: CourseCreate, db: Session = Depends(get_db)):
    instructor = db.get(User, payload.instructor_id)
    if not instructor:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Instructor not found",
        )

    new_course = Course.model_validate(payload)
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
    db: Session = Depends(get_db),
):
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found",
        )

    updates = payload.model_dump(exclude_unset=True)
    if "instructor_id" in updates and updates["instructor_id"] is not None:
        instructor = db.get(User, updates["instructor_id"])
        if not instructor:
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
def delete_course(course_id: int, db: Session = Depends(get_db)):
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found",
        )

    for row in db.exec(select(Progress).where(Progress.course_id == course_id)).all():
        db.delete(row)
    for row in db.exec(select(Enrollment).where(Enrollment.course_id == course_id)).all():
        db.delete(row)
    for row in db.exec(select(Material).where(Material.course_id == course_id)).all():
        db.delete(row)

    db.delete(course)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
