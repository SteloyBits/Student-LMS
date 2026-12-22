from datetime import datetime, timezone
from typing import Iterable

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import func
from sqlmodel import Session, select

try:
    from backend.database import get_db
    from backend.models import Course, Enrollment, Review, User, UserRole
    from backend.routers.auth import get_current_user, get_user_role
    from backend.schemas.learning import CourseReviewSummary, ReviewCreate, ReviewOut
except ModuleNotFoundError as exc:
    if exc.name != "backend" and not (exc.name or "").startswith("backend."):
        raise
    from database import get_db
    from models import Course, Enrollment, Review, User, UserRole
    from routers.auth import get_current_user, get_user_role
    from schemas.learning import CourseReviewSummary, ReviewCreate, ReviewOut

router = APIRouter(prefix="/courses", tags=["Reviews"])

_verified_review_table_engines: set[int] = set()


def ensure_reviews_table(db: Session) -> None:
    """Ensure the `reviews` table exists even on serverless deployments where startup DDL is skipped."""
    bind = db.get_bind()
    bind_key = id(bind)
    if bind_key in _verified_review_table_engines:
        return
    Review.__table__.create(bind=bind, checkfirst=True)
    _verified_review_table_engines.add(bind_key)


def get_course_rating_stats(
    db: Session, course_ids: Iterable[int]
) -> dict[int, tuple[float, int]]:
    """Return `{course_id: (average_rating, review_count)}` in a single grouped query."""
    ids = [cid for cid in set(course_ids) if cid is not None]
    if not ids:
        return {}

    ensure_reviews_table(db)
    rows = db.exec(
        select(
            Review.course_id,
            func.avg(Review.rating),
            func.count(Review.id),
        )
        .where(Review.course_id.in_(ids))
        .group_by(Review.course_id)
    ).all()

    stats: dict[int, tuple[float, int]] = {}
    for cid, avg_val, count_val in rows:
        avg_num = round(float(avg_val), 1) if avg_val is not None else 0.0
        stats[int(cid)] = (avg_num, int(count_val or 0))
    return stats


def _serialize_review(review: Review, user_map: dict[int, str]) -> ReviewOut:
    out = ReviewOut.model_validate(review)
    out.reviewer_name = user_map.get(review.user_id, "Learner")
    return out


@router.get("/{course_id}/reviews", response_model=CourseReviewSummary)
def list_course_reviews(course_id: int, db: Session = Depends(get_db)):
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found",
        )

    ensure_reviews_table(db)
    reviews = db.exec(
        select(Review)
        .where(Review.course_id == course_id)
        .order_by(Review.id.desc())
    ).all()

    user_ids = {r.user_id for r in reviews if r.user_id is not None}
    users = (
        db.exec(select(User).where(User.id.in_(user_ids))).all()
        if user_ids
        else []
    )
    user_map = {u.id: u.full_name for u in users if u.id is not None}

    distribution: dict[int, int] = {5: 0, 4: 0, 3: 0, 2: 0, 1: 0}
    total_score = 0
    for rev in reviews:
        star = max(1, min(5, int(rev.rating)))
        distribution[star] = distribution.get(star, 0) + 1
        total_score += star

    count = len(reviews)
    avg = round(total_score / count, 1) if count else 0.0

    return CourseReviewSummary(
        course_id=course_id,
        average_rating=avg,
        review_count=count,
        rating_distribution=distribution,
        reviews=[_serialize_review(r, user_map) for r in reviews],
    )


@router.post("/{course_id}/reviews", response_model=ReviewOut)
@router.put("/{course_id}/reviews", response_model=ReviewOut, include_in_schema=False)
def upsert_course_review(
    course_id: int,
    payload: ReviewCreate,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found",
        )

    if course.instructor_id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Instructors cannot review their own courses.",
        )

    role = get_user_role(db, current_user.id)
    if role != UserRole.ADMIN:
        enrollment = db.exec(
            select(Enrollment).where(
                Enrollment.user_id == current_user.id,
                Enrollment.course_id == course_id,
            )
        ).first()
        if not enrollment:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Please enroll in this course before submitting a rating or review.",
            )

    ensure_reviews_table(db)
    cleaned_comment = (payload.comment or "").strip() or None

    existing = db.exec(
        select(Review).where(
            Review.course_id == course_id,
            Review.user_id == current_user.id,
        )
    ).first()

    if existing:
        existing.rating = payload.rating
        existing.comment = cleaned_comment
        existing.updated_at = datetime.now(timezone.utc)
        db.add(existing)
        db.commit()
        db.refresh(existing)
        response.status_code = status.HTTP_200_OK
        return _serialize_review(existing, {current_user.id: current_user.full_name})

    new_review = Review(
        course_id=course_id,
        user_id=current_user.id,
        rating=payload.rating,
        comment=cleaned_comment,
    )
    db.add(new_review)
    db.commit()
    db.refresh(new_review)
    response.status_code = status.HTTP_201_CREATED
    return _serialize_review(new_review, {current_user.id: current_user.full_name})


@router.delete("/{course_id}/reviews/me", status_code=status.HTTP_204_NO_CONTENT)
def delete_my_course_review(
    course_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ensure_reviews_table(db)
    existing = db.exec(
        select(Review).where(
            Review.course_id == course_id,
            Review.user_id == current_user.id,
        )
    ).first()
    if not existing:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Review not found",
        )
    db.delete(existing)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/{course_id}/reviews/{review_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_course_review(
    course_id: int,
    review_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ensure_reviews_table(db)
    review = db.get(Review, review_id)
    if not review or review.course_id != course_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Review not found",
        )

    role = get_user_role(db, current_user.id)
    if review.user_id != current_user.id and role != UserRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only delete your own review.",
        )

    db.delete(review)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
