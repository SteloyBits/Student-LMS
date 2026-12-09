from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlmodel import Session, select

try:
    from backend.database import get_db
    from backend.models import Course, Material, Progress, User, UserRole
    from backend.routers.auth import get_current_user, get_user_role
    from backend.schemas.learning import ProgressCreate, ProgressOut, ProgressUpdate
except ImportError:
    from database import get_db
    from models import Course, Material, Progress, User, UserRole
    from routers.auth import get_current_user, get_user_role
    from schemas.learning import ProgressCreate, ProgressOut, ProgressUpdate

router = APIRouter(tags=["Progress"])


def _assert_self_or_admin(db: Session, current_user: User, target_user_id: int) -> None:
    if current_user.id == target_user_id:
        return
    if get_user_role(db, current_user.id) == UserRole.ADMIN:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="You can only update your own learning progress.",
    )


def _upsert_progress(
    db: Session,
    user_id: int,
    course_id: int,
    material_id: int,
    is_completed: bool,
) -> Progress:
    if not db.get(User, user_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    material = db.get(Material, material_id)
    if not material or material.course_id != course_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Material not found")

    record = db.exec(
        select(Progress).where(
            Progress.user_id == user_id,
            Progress.course_id == course_id,
            Progress.material_id == material_id,
        )
    ).first()

    if record:
        record.is_completed = is_completed
        record.updated_at = datetime.now(timezone.utc)
        db.add(record)
    else:
        record = Progress(
            user_id=user_id,
            course_id=course_id,
            material_id=material_id,
            is_completed=is_completed,
        )
        db.add(record)

    db.commit()
    db.refresh(record)
    return record


@router.get("/progress", response_model=list[ProgressOut])
@router.get("/progress/", response_model=list[ProgressOut], include_in_schema=False)
def list_progress(
    user_id: Optional[int] = None,
    course_id: Optional[int] = None,
    db: Session = Depends(get_db),
):
    statement = select(Progress)
    if user_id is not None:
        statement = statement.where(Progress.user_id == user_id)
    if course_id is not None:
        statement = statement.where(Progress.course_id == course_id)
    return db.exec(statement).all()


@router.post("/progress", response_model=ProgressOut, status_code=status.HTTP_201_CREATED)
@router.post(
    "/progress/",
    response_model=ProgressOut,
    status_code=status.HTTP_201_CREATED,
    include_in_schema=False,
)
def record_progress(
    payload: ProgressCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _assert_self_or_admin(db, current_user, payload.user_id)
    return _upsert_progress(
        db=db,
        user_id=payload.user_id,
        course_id=payload.course_id,
        material_id=payload.material_id,
        is_completed=payload.is_completed,
    )


@router.get("/courses/{course_id}/progress", response_model=list[ProgressOut])
def get_course_progress(
    course_id: int,
    user_id: Optional[int] = None,
    db: Session = Depends(get_db),
):
    if not db.get(Course, course_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")

    statement = select(Progress).where(Progress.course_id == course_id)
    if user_id is not None:
        if not db.get(User, user_id):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
        statement = statement.where(Progress.user_id == user_id)

    return db.exec(statement).all()


@router.get(
    "/users/{user_id}/courses/{course_id}/progress",
    response_model=list[ProgressOut],
)
def get_user_course_progress(
    user_id: int,
    course_id: int,
    db: Session = Depends(get_db),
):
    if not db.get(User, user_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    if not db.get(Course, course_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")

    return db.exec(
        select(Progress).where(
            Progress.user_id == user_id,
            Progress.course_id == course_id,
        )
    ).all()


@router.put(
    "/courses/{course_id}/materials/{material_id}/progress",
    response_model=ProgressOut,
)
@router.post(
    "/courses/{course_id}/materials/{material_id}/progress",
    response_model=ProgressOut,
    include_in_schema=False,
)
def update_material_progress(
    course_id: int,
    material_id: int,
    payload: ProgressUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _assert_self_or_admin(db, current_user, payload.user_id)
    return _upsert_progress(
        db=db,
        user_id=payload.user_id,
        course_id=course_id,
        material_id=material_id,
        is_completed=payload.is_completed,
    )


@router.delete(
    "/courses/{course_id}/materials/{material_id}/progress",
    status_code=status.HTTP_204_NO_CONTENT,
)
def reset_material_progress(
    course_id: int,
    material_id: int,
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _assert_self_or_admin(db, current_user, user_id)

    record = db.exec(
        select(Progress).where(
            Progress.user_id == user_id,
            Progress.course_id == course_id,
            Progress.material_id == material_id,
        )
    ).first()
    if not record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Progress record not found",
        )

    db.delete(record)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
