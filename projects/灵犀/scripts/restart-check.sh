#!/usr/bin/env bash
# 重启恢复检查钩子：只提供 start / write / read / stop 四个动作。
# 起服务、杀进程、比对标记由 verify.sh 完成。数据放 $RESTART_CHECK_DIR（临时目录）。
set -u

PRODUCT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BACKEND_DIR="$PRODUCT_DIR/backend"
VENV_PY="$BACKEND_DIR/.venv/bin/python"
PORT="${LINGXI_PORT:-18191}"
DATA_DIR="${RESTART_CHECK_DIR:-$PRODUCT_DIR/data/restart-check-tmp}"
DB_PATH="$DATA_DIR/lingxi.db"
PID_FILE="$DATA_DIR/server.pid"

err() { echo "$@" >&2; }

case "${1:-}" in
  start)
    mkdir -p "$DATA_DIR"
    if [ ! -x "$VENV_PY" ]; then
      err "找不到虚拟环境 $VENV_PY"
      exit 1
    fi
    if ! "$VENV_PY" -c "import socket; s=socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.bind(('127.0.0.1', $PORT)); s.close()" 2>/dev/null; then
      err "端口 $PORT 被占用，不杀别人的进程"
      exit 1
    fi
    cd "$BACKEND_DIR"
    LINGXI_FAKE_MODEL=1 LINGXI_FAKE_EXECUTOR=1 LINGXI_DB_PATH="$DB_PATH" LINGXI_PORT="$PORT" \
      nohup "$VENV_PY" -m uvicorn app.main:app --host 127.0.0.1 --port "$PORT" \
      > "$DATA_DIR/server.log" 2>&1 &
    echo $! > "$PID_FILE"
    # 等端口可响应
    for _ in $(seq 1 50); do
      if curl -fsS "http://127.0.0.1:$PORT/api/v1/health" >/dev/null 2>&1; then
        cat "$PID_FILE"
        exit 0
      fi
      sleep 0.2
    done
    err "服务启动超时，日志见 $DATA_DIR/server.log"
    exit 1
    ;;
  write)
    MARK="${2:?用法: restart-check.sh write <标记>}"
    RESP=$(curl -fsS -X POST "http://127.0.0.1:$PORT/api/v1/tasks" \
      -H 'Content-Type: application/json' \
      -d "{\"instruction\": \"$MARK\"}") || { err "写入失败"; exit 1; }
    echo "$RESP" | "$VENV_PY" -c "import sys,json; print(json.load(sys.stdin)['id'])"
    ;;
  read)
    ID="${2:?用法: restart-check.sh read <ID>}"
    RESP=$(curl -fsS "http://127.0.0.1:$PORT/api/v1/tasks/$ID") || { err "读取失败"; exit 1; }
    echo "$RESP" | "$VENV_PY" -c "import sys,json; print(json.load(sys.stdin)['instruction_digest'])"
    ;;
  stop)
    if [ -f "$PID_FILE" ]; then
      PID=$(cat "$PID_FILE")
      kill "$PID" 2>/dev/null || true
      rm -f "$PID_FILE"
    fi
    rm -rf "$DATA_DIR" 2>/dev/null || true
    echo "stopped"
    ;;
  *)
    err "用法: restart-check.sh {start|write|read|stop}"
    exit 1
    ;;
esac