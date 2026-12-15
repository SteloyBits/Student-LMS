from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlmodel import Session, select

try:
    from backend.database import get_db
    from backend.models import Course, Material, Progress, User, UserRole
    from backend.routers.auth import get_current_user, get_user_role
    from backend.schemas.learning import ProgressCreate, ProgressOut, ProgressUpdate
except ModuleNotFoundError as exc:
    if exc.name != "backend" and not (exc.name or "").startswith("backend."):
        raise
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
    caller_role: Optional[UserRole] = None,
) -> Progress:
    if not db.get(User, user_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    material = db.get(Material, material_id)
    if not material or material.course_id != course_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Material not found")

    target_role = get_user_role(db, user_id)
    enforce_sequential = target_role == UserRole.USER and caller_role != UserRole.ADMIN

    ordered_materials: list[Material] = []
    target_index = -1

    if enforce_sequential:
        ordered_materials = list(
            db.exec(
                select(Material)
                .where(Material.course_id == course_id)
                .order_by(Material.id)
            ).all()
        )
        for idx, item in enumerate(ordered_materials):
            if item.id == material_id:
                target_index = idx
                break

        if is_completed and target_index > 0:
            completed_rows = db.exec(
                select(Progress).where(
                    Progress.user_id == user_id,
                    Progress.course_id == course_id,
                    Progress.is_completed == True,  # noqa: E712
                )
            ).all()
            completed_ids = {row.material_id for row in completed_rows}

            for prev_mat in ordered_materials[:target_index]:
                if prev_mat.id not in completed_ids:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail=f'This material is locked. Complete "{prev_mat.title}" first.',
                    )

    record = db.exec(
        select(Progress).where(
            Progress.user_id == user_id,
            Progress.course_id == course_id,
            Progress.material_id == material_id,
        )
    ).first()

    now_utc = datetime.now(timezone.utc)
    if record:
        record.is_completed = is_completed
        record.updated_at = now_utc
        db.add(record)
    else:
        record = Progress(
            user_id=user_id,
            course_id=course_id,
            material_id=material_id,
            is_completed=is_completed,
        )
        db.add(record)

    # If a learner unchecks an earlier material, re-lock/reset downstream materials to keep sequence consistent
    if enforce_sequential and not is_completed and target_index >= 0:
        downstream_ids = {
            m.id for m in ordered_materials[target_index + 1 :] if m.id is not None
        }
        if downstream_ids:
            downstream_rows = db.exec(
                select(Progress).where(
                    Progress.user_id == user_id,
                    Progress.course_id == course_id,
                    Progress.material_id.in_(downstream_ids),
                    Progress.is_completed == True,  # noqa: E712
                )
            ).all()
            for d_row in downstream_rows:
                d_row.is_completed = False
                d_row.updated_at = now_utc
                db.add(d_row)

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
    caller_role = get_user_role(db, current_user.id)
    return _upsert_progress(
        db=db,
        user_id=payload.user_id,
        course_id=payload.course_id,
        material_id=payload.material_id,
        is_completed=payload.is_completed,
        caller_role=caller_role,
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
    caller_role = get_user_role(db, current_user.id)
    return _upsert_progress(
        db=db,
        user_id=payload.user_id,
        course_id=course_id,
        material_id=material_id,
        is_completed=payload.is_completed,
        caller_role=caller_role,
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

    caller_role = get_user_role(db, current_user.id)
    target_role = get_user_role(db, user_id)
    if target_role == UserRole.USER and caller_role != UserRole.ADMIN:
        ordered = list(
            db.exec(
                select(Material)
                .where(Material.course_id == course_id)
                .order_by(Material.id)
            ).all()
        )
        idx = next((i for i, m in enumerate(ordered) if m.id == material_id), -1)
        if idx >= 0:
            downstream_ids = {m.id for m in ordered[idx + 1 :] if m.id is not None}
            if downstream_ids:
                for d_row in db.exec(
                    select(Progress).where(
                        Progress.user_id == user_id,
                        Progress.course_id == course_id,
                        Progress.material_id.in_(downstream_ids),
                    )
                ).all():
                    db.delete(d_row)

    db.delete(record)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
