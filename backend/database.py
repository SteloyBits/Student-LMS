import os
from pathlib import Path
from urllib.parse import quote_plus

from dotenv import load_dotenv
from sqlalchemy import text
from sqlmodel import Session, SQLModel, create_engine

# Load environment variables from project root (.env first, then .env.local override)
ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env")
load_dotenv(ROOT_DIR / ".env.local", override=True)


def _normalize_postgres_url(url: str) -> str:
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://") :]
    if url.startswith("postgresql://"):
        return "postgresql+psycopg://" + url[len("postgresql://") :]
    return url


def _build_database_url() -> str:
    explicit_url = (os.getenv("DATABASE_URL") or "").strip()
    if explicit_url:
        return _normalize_postgres_url(explicit_url)

    # PostgreSQL / Supabase configuration (e.g. from .env.local)
    pg_user = (os.getenv("USER") or "").strip()
    pg_password = (os.getenv("DATABASE_PASSWORD") or "").strip()
    pg_host = (os.getenv("HOST") or "").strip()
    pg_port = (os.getenv("PORT") or "5432").strip() or "5432"
    pg_db = (os.getenv("DATABASE") or "").strip()

    if pg_user and pg_host and pg_db:
        encoded_password = quote_plus(pg_password)
        auth_part = f"{pg_user}:{encoded_password}" if pg_password else pg_user
        ssl_query = (
            "?sslmode=require"
            if pg_host not in ("localhost", "127.0.0.1")
            else ""
        )
        return f"postgresql+psycopg://{auth_part}@{pg_host}:{pg_port}/{pg_db}{ssl_query}"

    # MySQL configuration fallback (from .env)
    mysql_user = (os.getenv("DB_USER") or "").strip()
    mysql_password = (os.getenv("DB_PASSWORD") or "").strip()
    mysql_location = (os.getenv("DB_LOCATION") or "localhost:3306").strip() or "localhost:3306"
    mysql_db = (os.getenv("DB_NAME") or "").strip()

    if mysql_user and mysql_db and mysql_user != "YOUR_DB_USERNAME_HERE":
        encoded_password = quote_plus(mysql_password)
        auth_part = f"{mysql_user}:{encoded_password}" if mysql_password else mysql_user
        return f"mysql+pymysql://{auth_part}@{mysql_location}/{mysql_db}"

    # Local SQLite fallback when neither .env.local nor .env is configured
    sqlite_path = ROOT_DIR / "lms.db"
    return f"sqlite:///{sqlite_path.as_posix()}"


DATABASE_URL = _build_database_url()

connect_args: dict = {}
if DATABASE_URL.startswith("sqlite"):
    connect_args["check_same_thread"] = False
elif DATABASE_URL.startswith("postgresql+psycopg://") and (
    "pooler.supabase.com" in DATABASE_URL or ":6543/" in DATABASE_URL
):
    connect_args["prepare_threshold"] = None

engine = create_engine(DATABASE_URL, connect_args=connect_args, pool_pre_ping=True)


def get_db():
    with Session(engine) as session:
        yield session


def create_tables(target_engine=None) -> None:
    # Ensure all SQLModel table classes are imported and registered on SQLModel.metadata
    try:
        from backend import models  # noqa: F401
    except ImportError:
        import models  # noqa: F401

    SQLModel.metadata.create_all(target_engine or engine)


def test_connection() -> None:
    query = (
        text("SELECT sqlite_version();")
        if DATABASE_URL.startswith("sqlite")
        else text("SELECT version();")
    )
    with engine.connect() as conn:
        db_version = conn.execute(query).scalar()
        print("Connected to:", db_version)


if __name__ == "__main__":
    test_connection()
    create_tables()
    print("Tables created successfully on:", engine.url.render_as_string(hide_password=True))
