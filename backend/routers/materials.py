from typing import List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Response, status
from sqlmodel import Session, select

try:
    from backend.database import get_db
    from backend.models import Course, Material, Progress, User, UserRole
    from backend.routers.auth import get_user_role, require_roles
    from backend.schemas.user_course import MaterialBase, MaterialOut, MaterialUpdate
except ModuleNotFoundError as exc:
    if exc.name != "backend" and not (exc.name or "").startswith("backend."):
        raise
    from database import get_db
    from models import Course, Material, Progress, User, UserRole
    from routers.auth import get_user_role, require_roles
    from schemas.user_course import MaterialBase, MaterialOut, MaterialUpdate

router = APIRouter(prefix="/courses", tags=["Materials"])


def _assert_can_manage_materials(db: Session, current_user: User, course: Course) -> None:
    role = get_user_role(db, current_user.id)
    if role == UserRole.ADMIN:
        return
    if role == UserRole.INSTRUCTOR and course.instructor_id == current_user.id:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Instructors can only manage materials for their own courses.",
    )


def _serialize_materials_for_viewer(
    db: Session,
    course_id: int,
    materials: list[Material],
    viewer_user_id: Optional[int],
) -> list[MaterialOut]:
    if not materials:
        return []

    # Instructors and Admins are exempt from sequential locking
    if viewer_user_id is not None:
        viewer = db.get(User, viewer_user_id)
        if viewer and UserRole(viewer.role) in (UserRole.INSTRUCTOR, UserRole.ADMIN):
            return [MaterialOut.model_validate(m) for m in materials]

    completed_ids: set[int] = set()
    if viewer_user_id is not None:
        completed_rows = db.exec(
            select(Progress).where(
                Progress.user_id == viewer_user_id,
                Progress.course_id == course_id,
                Progress.is_completed == True,  # noqa: E712
            )
        ).all()
        completed_ids = {row.material_id for row in completed_rows}

    serialized: list[MaterialOut] = []
    all_previous_completed = True

    for index, mat in enumerate(materials):
        item = MaterialOut.model_validate(mat)
        is_locked = index > 0 and not all_previous_completed
        item.is_locked = is_locked
        if is_locked:
            item.resource_url = ""
        serialized.append(item)

        if mat.id not in completed_ids:
            all_previous_completed = False

    return serialized


@router.post(
    "/{course_id}/materials",
    response_model=MaterialOut,
    status_code=status.HTTP_201_CREATED,
)
@router.post(
    "/{course_id}/material",
    response_model=MaterialOut,
    status_code=status.HTTP_201_CREATED,
    include_in_schema=False,
)
def create_material(
    course_id: int,
    payload: MaterialBase,
    current_user: User = Depends(require_roles(UserRole.INSTRUCTOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found",
        )

    _assert_can_manage_materials(db, current_user, course)

    new_material = Material(
        course_id=course_id,
        title=payload.title,
        material_type=payload.material_type,
        resource_url=payload.resource_url,
    )
    db.add(new_material)
    db.commit()
    db.refresh(new_material)
    return new_material


@router.get("/{course_id}/materials", response_model=List[MaterialOut])
def get_course_materials(
    course_id: int,
    x_user_id: Optional[int] = Header(default=None, alias="X-User-Id"),
    db: Session = Depends(get_db),
):
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found",
        )

    statement = (
        select(Material)
        .where(Material.course_id == course_id)
        .order_by(Material.id)
    )
    materials = list(db.exec(statement).all())
    return _serialize_materials_for_viewer(db, course_id, materials, x_user_id)


@router.get("/{course_id}/materials/{material_id}", response_model=MaterialOut)
def get_material(
    course_id: int,
    material_id: int,
    x_user_id: Optional[int] = Header(default=None, alias="X-User-Id"),
    db: Session = Depends(get_db),
):
    material = db.get(Material, material_id)
    if not material or material.course_id != course_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Material not found",
        )

    ordered = list(
        db.exec(
            select(Material)
            .where(Material.course_id == course_id)
            .order_by(Material.id)
        ).all()
    )
    serialized = _serialize_materials_for_viewer(db, course_id, ordered, x_user_id)
    for item in serialized:
        if item.id == material_id:
            if item.is_locked:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Complete the preceding material first to unlock this resource.",
                )
            return item

    return MaterialOut.model_validate(material)


@router.put("/{course_id}/materials/{material_id}", response_model=MaterialOut)
def update_material(
    course_id: int,
    material_id: int,
    payload: MaterialUpdate,
    current_user: User = Depends(require_roles(UserRole.INSTRUCTOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found",
        )

    _assert_can_manage_materials(db, current_user, course)

    material = db.get(Material, material_id)
    if not material or material.course_id != course_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Material not found",
        )

    updates = payload.model_dump(exclude_unset=True)
    material.sqlmodel_update(updates)
    db.add(material)
    db.commit()
    db.refresh(material)
    return material


@router.delete(
    "/{course_id}/materials/{material_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_material(
    course_id: int,
    material_id: int,
    current_user: User = Depends(require_roles(UserRole.INSTRUCTOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found",
        )

    _assert_can_manage_materials(db, current_user, course)

    material = db.get(Material, material_id)
    if not material or material.course_id != course_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Material not found",
        )

    for row in db.exec(select(Progress).where(Progress.material_id == material_id)).all():
        db.delete(row)

    db.delete(material)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
