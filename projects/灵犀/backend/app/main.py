"""FastAPI 入口：挂载路由、临时验收页、统一错误结构。"""
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.routes import router
from app.core.db import init_db

STATIC_DIR = Path(__file__).resolve().parents[1] / "static"

app = FastAPI(title="灵犀 API", version="0.1.0")
app.include_router(router)


@app.on_event("startup")
def startup() -> None:
    init_db()


def _error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": {"code": code, "message": message}})


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    detail = exc.detail
    if isinstance(detail, dict) and "code" in detail:
        return _error(exc.status_code, detail["code"], detail.get("message", ""))
    return _error(exc.status_code, "http_error", str(detail))


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    return _error(422, "invalid_input", "请求参数不合法")


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    # 不泄露堆栈
    return _error(500, "internal_error", "服务内部错误")


@app.get("/")
def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/ca.crt")
def ca_cert() -> FileResponse:
    """自签证书下载入口（iPhone 一次性信任设置用）。"""
    from app.core.config import settings

    return FileResponse(settings.cert_path, media_type="application/x-x509-ca-cert", filename="lingxi.crt")


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

@app.middleware("http")
async def private_web_api(request: Request, call_next):
    from secrets import compare_digest
    from app.core.config import settings

    if settings.MOVIE_ONLY or settings.WEB:
        secret = settings.PROXY_SECRET
        supplied = request.headers.get("x-lingxi-proxy", "")
        if not secret or not compare_digest(secret.encode(), supplied.encode()):
            return _error(403, "forbidden", "请使用正式入口")
        path = request.url.path
        if settings.WEB and (path,request.method) in {
            ("/api/v1/transcribe","POST"), ("/api/v1/tasks","GET")
        }:
            return await call_next(request)
        if path != "/api/v1/health" and not (
            path.startswith("/api/v1/tasks/") or
            (path == "/api/v1/tasks" and request.method == "POST")
        ):
            return _error(404, "not_found", "入口不存在")
    return await call_next(request)
