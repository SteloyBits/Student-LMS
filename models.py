from database import Base, engine
from sqlalchemy import Column, Integer, String, Date, ForeignKey, Boolean, TIMESTAMP, null

class User(Base):
    __tablename__ = "users"
 
    id = Column(Integer, primary_key=True, unique=True, index=True)
    full_name = Column(String(150), nullable=False)
    email = Column(String(250), nullable=False, unique=True, index=True)
    hashed_password = Column(String(250), nullable=False)
    created_at = Column(TIMESTAMP, nullable=False, server_default=func.now())

class Course(Base):
    __tablename__ = "courses"

    id = Column(Integer, primary_key=True, unique=True, index=True)
    title = Column(String(150), nullable=False, index=True)
    category = Column(String(50), nullable=True, index=True)
    description = Column(String(250), nullable=False)
    instructor_id = Column(Integer, ForeignKey("instructors.id"), nullable=False)
    created_at = Column(TIMESTAMP, server_default=func.now())
    
class Material(Base):
    __tablenme__ = "materials"

    id = Column(Integer, primary_key=True, unique=True, index=True)
    course_id = Column(Integer, ForeignKey(course.id), nullable=False)
    title = Column(String(150), nullable=False)
    material_type = Column(ENUM('Document', 'Video', 'Quiz', 'Assignment'), nullable=False)
    resource_url = Column(String(500), nullable=False)
    created_at = Column(TIMESTAMP, server_default=func.now())

class Enrollment(Base):
    __tablename__ = "enrollments"

    id = Column(Integer, primary_key=True, index=True, unique=True)
    user_id = Column(Integer, ForeignKey(user.id), nullable=False)
    course_id = Column(Integer, ForeignKey(course.id), nullable=False)
    enrolled_at = Column(TIMESTAMP, server_default=func.now())

class Progress(Base):
    __tablename__ = "progress"

    id = Column(Integer, primary_key=True, index=True, unique=True)
    user_id = Column(Integer, ForeignKey(user.id), nullable=False)
    course_id = Column(Integer, ForeignKey(course.id), nullable=False)
    material_id = Column(Integer, ForeignKey(material.id), nullable=False)
    is_completed = Column(Boolean, default=False)
    updated_at = Column(TIMESTAMP, server_default=func.now())