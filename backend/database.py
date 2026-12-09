import logging
import os
from pathlib import Path
from urllib.parse import parse_qsl, quote_plus, urlencode, urlsplit, urlunsplit

from dotenv import load_dotenv
from sqlalchemy import inspect, text
from sqlalchemy.pool import NullPool
from sqlmodel import Session, SQLModel, create_engine

logger = logging.getLogger(__name__)

IS_VERCEL = bool(os.getenv("VERCEL"))

# Load local environment files when present (ignored if absent on Vercel)
ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env")
load_dotenv(ROOT_DIR / ".env.local", override=True)

# Non-libpq query params injected by Vercel/Supabase integrations that psycopg rejects
_UNSUPPORTED_PG_PARAMS = {"supa", "pgbouncer", "schema"}


def _normalize_postgres_url(url: str) -> str:
    if url.startswith("postgres://"):
        url = "postgresql+psycopg://" + url[len("postgres://") :]
    elif url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://") :]

    if url.startswith("postgresql+psycopg://"):
        parts = urlsplit(url)
        filtered_query = [
            (k, v)
            for k, v in parse_qsl(parts.query, keep_blank_values=True)
            if k.lower() not in _UNSUPPORTED_PG_PARAMS
        ]
        query_keys = {k.lower() for k, _ in filtered_query}
        hostname = (parts.hostname or "").lower()
        if hostname not in ("localhost", "127.0.0.1", "") and "sslmode" not in query_keys:
            filtered_query.append(("sslmode", "require"))
        url = urlunsplit(
            (parts.scheme, parts.netloc, parts.path, urlencode(filtered_query), parts.fragment)
        )

    return url


def _build_database_url() -> str:
    # Support DATABASE_URL as well as Vercel's automatic Supabase integration (POSTGRES_URL)
    explicit_url = (
        os.getenv("DATABASE_URL")
        or os.getenv("POSTGRES_URL")
        or os.getenv("SUPABASE_DB_URL")
        or ""
    ).strip()
    if explicit_url:
        return _normalize_postgres_url(explicit_url)

    # PostgreSQL / Supabase discrete parameters
    # Avoid reading generic Linux $USER on Vercel unless HOST and DATABASE are explicitly set
    pg_host = (os.getenv("PGHOST") or os.getenv("HOST") or "").strip()
    pg_db = (os.getenv("PGDATABASE") or os.getenv("DATABASE") or "").strip()
    pg_user = (
        os.getenv("PGUSER")
        or os.getenv("SUPABASE_USER")
        or (os.getenv("USER") if pg_host and pg_db else "")
        or ""
    ).strip()
    pg_password = (
        os.getenv("PGPASSWORD") or os.getenv("DATABASE_PASSWORD") or ""
    ).strip()
    pg_port = (os.getenv("PGPORT") or os.getenv("PORT") or "5432").strip() or "5432"

    if pg_user and pg_host and pg_db:
        encoded_password = quote_plus(pg_password)
        auth_part = f"{pg_user}:{encoded_password}" if pg_password else pg_user
        raw_url = f"postgresql+psycopg://{auth_part}@{pg_host}:{pg_port}/{pg_db}"
        return _normalize_postgres_url(raw_url)

    # MySQL fallback (from local .env)
    mysql_user = (os.getenv("DB_USER") or "").strip()
    mysql_password = (os.getenv("DB_PASSWORD") or "").strip()
    mysql_location = (os.getenv("DB_LOCATION") or "localhost:3306").strip() or "localhost:3306"
    mysql_db = (os.getenv("DB_NAME") or "").strip()

    if mysql_user and mysql_db and mysql_user != "YOUR_DB_USERNAME_HERE":
        encoded_password = quote_plus(mysql_password)
        auth_part = f"{mysql_user}:{encoded_password}" if mysql_password else mysql_user
        return f"mysql+pymysql://{auth_part}@{mysql_location}/{mysql_db}"

    # SQLite fallback (/tmp on Vercel's read-only filesystem, project root locally)
    if IS_VERCEL:
        logger.warning(
            "DATABASE_URL is not configured on Vercel; falling back to ephemeral /tmp/lms.db"
        )
        return "sqlite:////tmp/lms.db"

    sqlite_path = ROOT_DIR / "lms.db"
    return f"sqlite:///{sqlite_path.as_posix()}"


DATABASE_URL = _build_database_url()

connect_args: dict = {}
engine_kwargs: dict = {"pool_pre_ping": True}

if DATABASE_URL.startswith("sqlite"):
    connect_args["check_same_thread"] = False
elif DATABASE_URL.startswith("postgresql+psycopg://"):
    if "pooler.supabase.com" in DATABASE_URL or ":6543/" in DATABASE_URL or IS_VERCEL:
        # Safe for both Session Pooler (5432) and Transaction Pooler (6543)
        connect_args["prepare_threshold"] = None
    if IS_VERCEL:
        # Prevent idle connection exhaustion across concurrent serverless instances
        engine_kwargs["poolclass"] = NullPool
        engine_kwargs.pop("pool_pre_ping", None)

engine = create_engine(DATABASE_URL, connect_args=connect_args, **engine_kwargs)


def get_db():
    with Session(engine) as session:
        yield session


def create_tables(target_engine=None) -> None:
    try:
        from backend import models  # noqa: F401
    except ImportError:
        import models  # noqa: F401

    active_engine = target_engine or engine
    SQLModel.metadata.create_all(active_engine)

    # Idempotent column migration for existing databases (e.g. Supabase users table created prior to RBAC)
    inspector = inspect(active_engine)
    if "users" in inspector.get_table_names():
        existing_cols = {col["name"] for col in inspector.get_columns("users")}
        if "role" not in existing_cols:
            with active_engine.begin() as conn:
                conn.execute(
                    text(
                        "ALTER TABLE users ADD COLUMN role VARCHAR(20) NOT NULL DEFAULT 'user'"
                    )
                )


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
