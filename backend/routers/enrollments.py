from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlmodel import Session, select

try:
    from backend.database import get_db
    from backend.models import Enrollment, Course, User
    from backend.schemas.user_course import 
except ImportError:
    from database import get_db
    from models import Course, User
    from schemas.user_course import 

router = APIRouter(prefix="/enrollments", tags=["enrollments"])

