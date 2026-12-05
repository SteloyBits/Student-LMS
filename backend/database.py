import os
from pathlib import Path
from urllib.parse import quote_plus

from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

# Load environment variables from project root .env
ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv()


def _build_database_url() -> str:
    explicit_url = os.getenv("DATABASE_URL", "").strip()
    if explicit_url:
        return explicit_url

    db_user = os.getenv("USER", "").strip()
    db_password = os.getenv("DATABASE_PASSWORD", "").strip()
    db_location = os.getenv("HOST", "localhost").strip() or "localhost"
    db_port = os.getenv("PORT").strip() or 3306
    db_name = os.getenv("DATABASE", "").strip()

    if db_user and db_name and db_user != "YOUR_DB_USERNAME_HERE":
        encoded_password = quote_plus(db_password)
        auth_part = f"{db_user}:{encoded_password}" if db_password else db_user
        return f"mysql+pymysql://{auth_part}@{db_location}:{db_port}/{db_name}"

    # Fallback to local SQLite database when .env is not yet configured
    sqlite_path = ROOT_DIR / "lms.db"
    return f"sqlite:///{sqlite_path.as_posix()}"


DATABASE_URL = _build_database_url()

connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, connect_args=connect_args, pool_pre_ping=True)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
