"""SQLite 引擎与建表（Alembic 暂缓，见阶段 2-1 技术开发文档第二节）。"""
from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import settings


class Base(DeclarativeBase):
    pass


def _engine():
    settings.db_path.parent.mkdir(parents=True, exist_ok=True)
    return create_engine(
        f"sqlite:///{settings.db_path}",
        connect_args={"check_same_thread": False},
    )


engine = _engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def init_db() -> None:
    from app.models import models  # noqa: F401  确保模型已注册

    Base.metadata.create_all(engine)
    # 轻量迁移：老库补 result_note 列（2-2 新增）
    from sqlalchemy import text

    with engine.begin() as conn:
        cols = [row[1] for row in conn.execute(text("PRAGMA table_info(tasks)"))]
        if "result_note" not in cols:
            conn.execute(text("ALTER TABLE tasks ADD COLUMN result_note VARCHAR(200)"))


def get_session() -> Session:
    return SessionLocal()