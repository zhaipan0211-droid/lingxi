"""配置：全部从环境变量 / .env 读取，代码不硬编码密钥。"""
import os
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parents[2]
PRODUCT_DIR = BACKEND_DIR.parent

# 加载 backend/.env（若存在）；环境变量优先
load_dotenv(BACKEND_DIR / ".env")


class Settings:
    WEB: bool = os.getenv("LINGXI_WEB") == "1"
    MOVIE_ONLY: bool = os.getenv("LINGXI_MOVIE_ONLY") == "1"
    PROXY_SECRET: str = os.getenv("LINGXI_PROXY_SECRET", "")
    MODEL_API_KEY: str = os.getenv("MODEL_API_KEY", "")
    MODEL_BASE_URL: str = os.getenv("MODEL_BASE_URL", "https://api.deepseek.com")
    MODEL_NAME: str = os.getenv("MODEL_NAME", "deepseek-chat")
    MODEL_TIMEOUT_SECONDS: float = float(os.getenv("MODEL_TIMEOUT_SECONDS", "30"))
    MODEL_MAX_RETRIES: int = int(os.getenv("MODEL_MAX_RETRIES", "2"))
    FAKE_MODEL: bool = os.getenv("LINGXI_FAKE_MODEL", "0") == "1"
    FAKE_EXECUTOR: bool = os.getenv("LINGXI_FAKE_EXECUTOR", "0") == "1"
    FAKE_ASR: bool = os.getenv("LINGXI_FAKE_ASR", "0") == "1"
    ASR_MODEL: str = os.getenv("LINGXI_ASR_MODEL", "small")
    EXEC_TIMEOUT_SECONDS: float = float(os.getenv("LINGXI_EXEC_TIMEOUT_SECONDS", "90"))
    DEFAULT_OWNER: str = os.getenv("LINGXI_DEFAULT_OWNER", "default")
    TASK_RETENTION_DAYS: int = int(os.getenv("LINGXI_TASK_RETENTION_DAYS", "30"))
    PORT: int = int(os.getenv("LINGXI_PORT", "18000"))

    @property
    def db_path(self) -> Path:
        raw = os.getenv("LINGXI_DB_PATH", "").strip()
        if raw:
            return Path(raw)
        return PRODUCT_DIR / "data" / "lingxi.db"

    @property
    def cert_path(self) -> Path:
        return PRODUCT_DIR / "data" / "certs" / "lingxi.crt"

    @property
    def key_path(self) -> Path:
        return PRODUCT_DIR / "data" / "certs" / "lingxi.key"


settings = Settings()
