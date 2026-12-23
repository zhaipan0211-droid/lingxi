# 灵犀

手机网页说一句话，Mac 自动干活，手机上看进度和结果。本仓库是产品「灵犀」的全部代码与文档。

## 正式前端 · 阶段 3-3

点一次麦克风，说完自动执行。支持文字和语音搜片、填腾讯会议号、快速建会、紧急停止和刷新恢复。首页优先找回进行中的任务。[历史任务](http://127.0.0.1:3131/history)按日期分组，支持按进行中、搜片、会议筛选，详情返回原列表位置。只用于可信局域网内单人演示。

### 使用前
- Mac 上登录腾讯会议，回到默认 720 × 480 首页。允许执行后端的应用使用 macOS 辅助功能。已有会议会阻止新建。加会只填写号码，不点加入、不发邀请。不支持后端自动结束已开始的会议。
- 手机需要和 Mac 在同一可信网络中，使用已信任的 HTTPS 地址，首次允许麦克风权限。遇到证书警告不要直接跳过。Mac 后端将录音在内存中用 Whisper small 转写，首次运行需要模型缓存。指令文字交给 DeepSeek 解析，会议号本机提取，详情、截图和模型请求不包含实际填入的会议号。语音限 30 秒、5 MiB。
- 快速操作和输入指令共享任务接口，历史和语音原文不会进入浏览器地址。语音捕获与转写阶段点取消或退到后台即丢弃。正式任务下发后按 ID 回查，已执行的动作不承诺撤销。

### 本机启动
在工具包根目录打开终端。需先安装本机 Chrome，保留已配好的 backend/.env、Python 虚拟环境和 data/certs 下的本机证书。全新环境先按下方后端说明安装 Python 依赖、配置模型，不需要启动临时服务。

```bash
cd projects/灵犀
backend/.venv/bin/python -m pip install -r backend/requirements.txt
(cd frontend && npm ci && npm run build)
node scripts/start.mjs
```

第一次构建后只需在产品目录运行最后一行。启动器同时管理本机 API（127.0.0.1:18001）、正式站点（127.0.0.1:3131）、仅本机设备授权页（127.0.0.1:3133）和地址匹配时的手机 HTTPS 入口（3443）。启动时生成仅供进程间使用的随机凭证，不写入浏览器或磁盘。终端按 Ctrl+C 一起停止。端口被占用时先核实现有服务。手机地址按 en0 与证书匹配结果显示，地址不符时只开放本机。仅允许一台已配对浏览器，重启需重配。此入口不用于公网。

打开 [Mac 首页](http://127.0.0.1:3131/)，按[手机操作清单](docs/evidence/阶段3-3/照着做清单.md)验证。任务存入 data/lingxi.db，正式入口独立归属。不会自动登录网站，不提供远程媒体控制。

历史页显示正式入口近 30 天记录，全部视图每次增加 20 条，最多 100 条，其他分类直接从最新 100 条筛选。日期限制同时用于详情和停止接口，未清理旧库。按任务编号恢复状态，已打开页面断网时保留上次结果。浏览器刷新需可访问 Mac。任务因进程退出而中断时不会自动重做。生产构建用 standalone，pack.mjs 同步静态资源。本机以 Node 启动，frontend/Dockerfile 仅供前端构建准备，尚未运行容器，不包含 Mac 桌面执行能力。

### 验证
在工具包根目录运行 `bash verify.sh 灵犀 阶段3-3`。如需重跑本阶段真实冒烟，在产品目录运行 `backend/.venv/bin/python scripts/smoke_history.py`。该脚本用独立临时库调用真实模型、打开 Chrome 搜片并核对播放、历史、重新连接和去重。复测上一阶段语音时保持正式服务运行，在产品目录运行 `backend/.venv/bin/python scripts/smoke_voice.py`。需要 macOS 的 Tingting 语音和 ffmpeg，会调用正式转写接口与真实模型，验证三种意图和参数，不操作会议。自动化测试可单独在 frontend 运行 `npm test -- --run`、在 backend 运行 `.venv/bin/python -m pytest -q`。自检重启验证使用隔离的临时数据库与本机端口 18191。

## 阶段 2 后端开发记录

MiMo 已交付电影、会议和语音后端。临时服务已停用，以下命令只用于本机回查。不要把旧入口开放到局域网。

## 启动（开发演示）

```bash
cd projects/灵犀/backend
python3.12 -m venv .venv
.venv/bin/pip install -r requirements.txt
test -e .env || cp .env.example .env        # 填入 MODEL_API_KEY（DeepSeek）
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 18000
```

打开 <http://127.0.0.1:18000> 即临时验收页（阶段 3 做好正式前端后废弃）。
无 Key 时服务也能起，只是解析会失败（状态"解析失败"）；测试不依赖 Key。

## 验证

```bash
# mock 自动化测试（离线，不调真实模型）
cd projects/灵犀/backend && .venv/bin/pytest -q

# 真实模型冒烟（需要 .env 里有 Key；自动写 docs/evidence/阶段2-1/冒烟记录.md）
cd projects/灵犀 && backend/.venv/bin/python scripts/smoke.py 阶段2-1

# 真实冒烟 + 真实执行（阶段2-2：会真的打开 Chrome 搜片播放，自动截图）
cd projects/灵犀 && backend/.venv/bin/python scripts/smoke.py 阶段2-2 --execute

# 一键核验（在工具包根目录执行）
./verify.sh 灵犀 阶段2-1
```

## 说明

- 密钥放 `backend/.env`（已被 .gitignore 忽略），不要写进任何会提交的文件。
- 数据在 `data/lingxi.db`（SQLite，已被 .gitignore 忽略），服务重启后仍在。
- 任务记录保留 30 天；日志与审计不记录指令原文、会议码。