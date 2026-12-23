"""请求 / 响应 / 意图的结构定义（Pydantic 强校验）。"""
from pydantic import BaseModel, Field


class TaskCreate(BaseModel):
    source: str = Field(default="text", pattern="^(text|movie|voice)$")
    instruction: str = Field(min_length=1, max_length=500)


class TaskOut(BaseModel):
    id: str
    status: str
    instruction_digest: str
    intent: dict | None = None
    error_code: str | None = None
    result_note: str | None = None
    created_at: str
    updated_at: str


class TaskCreated(BaseModel):
    id: str
    status: str
    created_at: str


class TaskList(BaseModel):
    items: list[TaskOut]
    total: int


class ErrorBody(BaseModel):
    code: str
    message: str


class ErrorOut(BaseModel):
    error: ErrorBody


class Intent(BaseModel):
    """模型输出的结构化意图；校验不过即视为解析失败。"""

    action: str = Field(pattern="^(search_movie|join_meeting|create_meeting|unknown)$")
    params: dict = Field(default_factory=dict)
    summary: str = Field(min_length=1, max_length=100)