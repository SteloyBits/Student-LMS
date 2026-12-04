from pydantic import BaseModel, Optional, EmailStr
from datetime import datetime
from typing import Optional, Union


class CourseBase(BaseModel):
    title: str
    description: Optional[str] = None
    instructor_id: int
    
class CourseOut(BaseModel):
    id: int
    title: str
    description: Optional[str] = None
    instructor_id: int

    class Config:
        from_attributes = True
    
class UserCreate(BaseModel):
    id: int
    username: str
    email: EmailStr
    full_name: str
    role: Optional[str] = None
    password: str

class MaterialCreate(BaseModel):
    id: int
    course_id: int
    title: str
    file_path: str
    file_type: str

class MaterialUpdate(BaseModel):
    id: int
    course_id: int
    title: str
    file_path: str
    file_type: str
    
    class Config:
        from_attributes = True
