import logging
import os
import re
from pathlib import Path
from typing import Optional
from urllib.parse import parse_qsl, quote, quote_plus, unquote, urlencode, urlsplit, urlunsplit

from dotenv import load_dotenv
from fastapi import HTTPException, status
from sqlalchemy import inspect, text
from sqlalchemy.pool import NullPool
from sqlmodel import Session, SQLModel, create_engine

logger = logging.getLogger(__name__)

IS_VERCEL = bool(os.getenv("VERCEL"))

# Load local environment files only when running outside Vercel so local files
# can never override Vercel Dashboard Environment Variables.
ROOT_DIR = Path(__file__).resolve().parent.parent
if not IS_VERCEL:
    load_dotenv(ROOT_DIR / ".env")
    load_dotenv(ROOT_DIR / ".env.local", override=True)

# Non-libpq query params injected by Vercel/Supabase/Prisma integrations that psycopg/psycopg2 reject
_UNSUPPORTED_PG_PARAMS = {"supa", "pgbouncer", "schema", "connection_limit", "pool_timeout"}

_SUPABASE_REF_RE = re.compile(r"(?:https?://|db\.)([a-z0-9]{15,25})\.supabase\.co", re.IGNORECASE)


def _get_pg_scheme() -> str:
    """Select a working PostgreSQL SQLAlchemy dialect+driver with automatic binary fallback."""
    try:
        from psycopg import pq  # Verifies bundled libpq / psycopg_binary actually loaded

        _ = pq.__impl__
        return "postgresql+psycopg"
    except Exception as exc:
        logger.warning("psycopg pq wrapper unavailable (%s); falling back to psycopg2", exc)
        try:
            import psycopg2  # noqa: F401

            return "postgresql+psycopg2"
        except Exception:
            return "postgresql+psycopg"


def _infer_supabase_project_ref() -> str:
    explicit_ref = (os.getenv("SUPABASE_PROJECT_REF") or "").strip().strip("\"'")
    if explicit_ref:
        return explicit_ref

    for env_key in (
        "SUPABASE_URL",
        "NEXT_PUBLIC_SUPABASE_URL",
        "POSTGRES_URL_NON_POOLING",
        "POSTGRES_HOST",
        "SUPABASE_DB_URL",
    ):
        val = (os.getenv(env_key) or "").strip()
        if not val:
            continue
        match = _SUPABASE_REF_RE.search(val)
        if match:
            return match.group(1)
    return ""


def _clean_env(value: Optional[str]) -> str:
    if not value:
        return ""
    cleaned = value.strip()
    if len(cleaned) >= 2 and cleaned[0] == cleaned[-1] and cleaned[0] in ("\"", "'"):
        cleaned = cleaned[1:-1].strip()
    return cleaned


def _normalize_postgres_url(url: str) -> str:
    url = _clean_env(url)
    pg_scheme = _get_pg_scheme()

    for prefix in (
        "postgres://",
        "postgresql://",
        "postgresql+psycopg://",
        "postgresql+psycopg2://",
    ):
        if url.startswith(prefix):
            rest = url[len(prefix) :]
            break
    else:
        return url

    # Split userinfo on the LAST '@' before host/path so raw '@', '#', '?', '[', ']'
    # inside passwords never corrupt urlsplit() or raise ValueError('Invalid IPv6 URL').
    userinfo, sep, host_and_path = rest.rpartition("@")
    if sep == "@":
        raw_user, has_pw, raw_pw = userinfo.partition(":")
        decoded_user = unquote(raw_user)

        # Auto-upgrade plain 'postgres' username on Supabase Supavisor pooler when project ref is known
        host_preview = host_and_path.split("/", 1)[0].split("?", 1)[0].split(":", 1)[0].lower()
        if host_preview.endswith(".pooler.supabase.com") and decoded_user == "postgres":
            inferred_ref = _infer_supabase_project_ref()
            if inferred_ref:
                decoded_user = f"postgres.{inferred_ref}"

        safe_user = quote(decoded_user, safe=".-_")
        if has_pw:
            safe_pw = quote(unquote(raw_pw), safe="")
            safe_auth = f"{safe_user}:{safe_pw}"
        else:
            safe_auth = safe_user
        rebuilt = f"{pg_scheme}://{safe_auth}@{host_and_path}"
    else:
        rebuilt = f"{pg_scheme}://{rest}"

    parts = urlsplit(rebuilt)
    filtered_query = [
        (k, v)
        for k, v in parse_qsl(parts.query, keep_blank_values=True)
        if k.lower() not in _UNSUPPORTED_PG_PARAMS
    ]
    query_keys = {k.lower() for k, _ in filtered_query}
    hostname = (parts.hostname or "").lower()
    if hostname not in ("localhost", "127.0.0.1", "") and "sslmode" not in query_keys:
        filtered_query.append(("sslmode", "require"))

    return urlunsplit(
        (parts.scheme, parts.netloc, parts.path, urlencode(filtered_query), parts.fragment)
    )


def _build_database_url() -> str:
    # Support DATABASE_URL as well as Vercel's automatic Supabase/Postgres integrations.
    # Prefer pooled IPv4 URLs over non-pooling direct IPv6 URLs on serverless runtimes.
    for key in (
        "DATABASE_URL",
        "POSTGRES_URL",
        "POSTGRES_PRISMA_URL",
        "SUPABASE_DB_URL",
        "POSTGRES_URL_NON_POOLING",
    ):
        explicit_url = _clean_env(os.getenv(key))
        if explicit_url:
            return _normalize_postgres_url(explicit_url)

    # PostgreSQL / Supabase discrete parameters
    # Avoid reading generic Linux $USER on Vercel unless HOST and DATABASE are explicitly set
    pg_host = _clean_env(
        os.getenv("PGHOST")
        or os.getenv("POSTGRES_HOST")
        or os.getenv("SUPABASE_DB_HOST")
        or os.getenv("HOST")
    )
    pg_db = _clean_env(
        os.getenv("PGDATABASE")
        or os.getenv("POSTGRES_DATABASE")
        or os.getenv("DATABASE")
    )
    pg_user = _clean_env(
        os.getenv("PGUSER")
        or os.getenv("POSTGRES_USER")
        or os.getenv("SUPABASE_USER")
        or (os.getenv("USER") if pg_host and pg_db else "")
    )
    pg_password = _clean_env(
        os.getenv("PGPASSWORD")
        or os.getenv("POSTGRES_PASSWORD")
        or os.getenv("SUPABASE_DB_PASSWORD")
        or os.getenv("DATABASE_PASSWORD")
    )
    pg_port = (
        _clean_env(os.getenv("PGPORT") or os.getenv("POSTGRES_PORT") or os.getenv("PORT"))
        or "5432"
    )

    if pg_user and pg_host and pg_db:
        if pg_host.lower().endswith(".pooler.supabase.com") and pg_user == "postgres":
            inferred_ref = _infer_supabase_project_ref()
            if inferred_ref:
                pg_user = f"postgres.{inferred_ref}"
        encoded_password = quote_plus(pg_password)
        auth_part = f"{pg_user}:{encoded_password}" if pg_password else pg_user
        raw_url = f"postgresql://{auth_part}@{pg_host}:{pg_port}/{pg_db}"
        return _normalize_postgres_url(raw_url)

    # MySQL fallback (for local development only)
    mysql_user = _clean_env(os.getenv("DB_USER"))
    mysql_password = _clean_env(os.getenv("DB_PASSWORD"))
    mysql_location = _clean_env(os.getenv("DB_LOCATION")) or "localhost:3306"
    mysql_db = _clean_env(os.getenv("DB_NAME"))

    if not IS_VERCEL and mysql_user and mysql_db and mysql_user != "YOUR_DB_USERNAME_HERE":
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


DB_INIT_ERROR: Optional[str] = None
try:
    DATABASE_URL = _build_database_url()
except Exception as exc:
    logger.error("Failed to build DATABASE_URL: %s", exc)
    DB_INIT_ERROR = f"Invalid database URL configuration: {exc}"
    DATABASE_URL = "sqlite:////tmp/lms.db" if IS_VERCEL else f"sqlite:///{(ROOT_DIR / 'lms.db').as_posix()}"

USING_EPHEMERAL_SQLITE = IS_VERCEL and DATABASE_URL.startswith("sqlite")

connect_args: dict = {}
engine_kwargs: dict = {"pool_pre_ping": True}

if DATABASE_URL.startswith("sqlite"):
    connect_args["check_same_thread"] = False
elif DATABASE_URL.startswith("postgresql+"):
    connect_args["connect_timeout"] = 10
    if DATABASE_URL.startswith("postgresql+psycopg://"):
        if "pooler.supabase.com" in DATABASE_URL or ":6543/" in DATABASE_URL or IS_VERCEL:
            # Safe for both Supabase Session Pooler (5432) and Transaction Pooler (6543)
            connect_args["prepare_threshold"] = None
    if IS_VERCEL:
        # Prevent idle connection exhaustion across concurrent serverless instances
        engine_kwargs["poolclass"] = NullPool
        engine_kwargs.pop("pool_pre_ping", None)

try:
    engine = create_engine(DATABASE_URL, connect_args=connect_args, **engine_kwargs)
except Exception as exc:
    logger.error("Failed to initialize SQLAlchemy engine: %s", exc)
    DB_INIT_ERROR = f"Failed to initialize database engine: {exc}"
    engine = None  # type: ignore[assignment]

_initialized_sqlite_engines: set[int] = set()


def get_db():
    if DB_INIT_ERROR or engine is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=DB_INIT_ERROR or "Database engine is unavailable.",
        )

    is_ephemeral_vercel_sqlite = IS_VERCEL and str(engine.url) == "sqlite:////tmp/lms.db"
    if is_ephemeral_vercel_sqlite and os.getenv("ALLOW_VERCEL_SQLITE", "").strip() not in (
        "1",
        "true",
        "TRUE",
    ):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Production database is not configured. Add DATABASE_URL "
                "(your Supabase Session Pooler URI) in Vercel Project Settings -> "
                "Environment Variables and redeploy."
            ),
        )

    # Guarantee SQLite tables exist even when serverless ASGI adapters skip lifespan
    if str(engine.url).startswith("sqlite") and id(engine) not in _initialized_sqlite_engines:
        create_tables(engine)
        _initialized_sqlite_engines.add(id(engine))

    with Session(engine) as session:
        yield session


def create_tables(target_engine=None) -> None:
    try:
        from backend import models  # noqa: F401
    except ModuleNotFoundError as exc:
        if exc.name != "backend" and not (exc.name or "").startswith("backend."):
            raise
        import models  # noqa: F401

    active_engine = target_engine or engine
    if active_engine is None:
        return

    SQLModel.metadata.create_all(active_engine)
    if str(active_engine.url).startswith("sqlite"):
        _initialized_sqlite_engines.add(id(active_engine))

    # Idempotent column migration for existing databases (e.g. users table created prior to RBAC)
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
