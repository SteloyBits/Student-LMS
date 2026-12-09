from typing import List

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlmodel import Session, select

try:
    from backend.database import get_db
    from backend.models import Course, Material, Progress
    from backend.schemas.user_course import MaterialBase, MaterialOut, MaterialUpdate
except ImportError:
    from database import get_db
    from models import Course, Material, Progress
    from schemas.user_course import MaterialBase, MaterialOut, MaterialUpdate

router = APIRouter(prefix="/courses", tags=["Materials"])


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
    db: Session = Depends(get_db),
):
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found",
        )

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
def get_course_materials(course_id: int, db: Session = Depends(get_db)):
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found",
        )

    statement = select(Material).where(Material.course_id == course_id)
    return db.exec(statement).all()


@router.get("/{course_id}/materials/{material_id}", response_model=MaterialOut)
def get_material(course_id: int, material_id: int, db: Session = Depends(get_db)):
    material = db.get(Material, material_id)
    if not material or material.course_id != course_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Material not found",
        )
    return material


@router.put("/{course_id}/materials/{material_id}", response_model=MaterialOut)
def update_material(
    course_id: int,
    material_id: int,
    payload: MaterialUpdate,
    db: Session = Depends(get_db),
):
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
    db: Session = Depends(get_db),
):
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
