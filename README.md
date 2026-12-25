<div align="center">

<img src="assets/lingxi-icon.svg" width="148" height="148" alt="灵犀的 logo">

# 灵犀

**手机网页说一句话 → Mac 自动干活 → 手机上看进度和结果**

一个面向本机演示的指令驱动电脑执行器。你在手机网页里输入一句自然语言（也可以轻点麦克风说一句），系统把它解析成结构化意图，驱动这台 Mac 搜索并播放电影视频、或处理腾讯会议的加入与创建，再把状态和结果实时反馈到手机上。它不让你学命令行，也不替你远程控制电脑——手机只发出指令和看结果，动手的一直是你这台 Mac。

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
![形态](https://img.shields.io/badge/形态-手机网页_+_Mac_执行器-3776AB.svg)
![后端](https://img.shields.io/badge/后端-Python_3.12_+_FastAPI-009688.svg)
![前端](https://img.shields.io/badge/前端-Next.js_+_TypeScript-black.svg)
![模型](https://img.shields.io/badge/模型-DeepSeek_+_本机_Whisper-blueviolet.svg)

[交付内容](#-交付内容) · [它能帮你做什么](#-它能帮你做什么) · [核心链路](#-核心一句话到任务完成) · [快速开始](#-快速开始) · [常见问题](#-常见问题)

</div>

---

## 📦 交付内容

<table>
<tr><th align="left" width="16%"><img src="assets/spacer.png" width="2000" height="1" align="left" alt="">部分</th><th align="left" width="44%">是什么</th><th align="left" width="20%">适合</th><th align="left" width="20%">位置</th></tr>
<tr><td><b>正式网页</b></td><td>移动端优先的深色光球界面：文字输入、一键语音、快捷入口、任务进度与结果、紧急停止、最近 30 天历史任务</td><td>手机和桌面浏览器日常使用</td><td><a href="projects/灵犀/frontend/">projects/灵犀/frontend/</a></td></tr>
<tr><td><b>后端服务</b></td><td>FastAPI + SQLite：意图解析、任务持久化、浏览器自动化执行、腾讯会议唤起、本机语音转写</td><td>跑在 Mac 上，负责理解与执行</td><td><a href="projects/灵犀/backend/">projects/灵犀/backend/</a></td></tr>
<tr><td><b>启动器与脚本</b></td><td>一条命令同时拉起本机 API、正式站点、授权页和手机 HTTPS 入口；冒烟与重启验证脚本</td><td>本机启动与验收</td><td><a href="projects/灵犀/scripts/">projects/灵犀/scripts/</a></td></tr>
<tr><td><b>文档与证据包</b></td><td>PRD、技术适配声明、前端适配声明、各阶段开发文档、照着做清单、是否表、自检输出、真实冒烟记录</td><td>了解设计取舍与逐项核对</td><td><a href="projects/灵犀/docs/">projects/灵犀/docs/</a></td></tr>
<tr><td><b>开发工具包</b></td><td>驱动整个产品从 PRD 到上线的规则卡、手册、自检脚本与流程管家</td><td>想用同样流程做别的产品</td><td><a href="./AGENTS.md">AGENTS.md</a> · <a href="./开始看这里.md">开始看这里.md</a></td></tr>
</table>

## 🎯 它能帮你做什么

<table>
<tr><th align="left" width="26%"><img src="assets/spacer.png" width="2000" height="1" align="left" alt="">你手上有</th><th align="left" width="24%">你说</th><th align="left" width="50%">你拿到</th></tr>
<tr><td>💬 一个想看的电影名</td><td>「找一下《流浪地球》并播放」</td><td>Mac 上的 Chrome 自动搜索并打开相关视频；手机显示实际打开的标题和任务状态</td></tr>
<tr><td>📞 一个会议号</td><td>「加入腾讯会议，会议码 1234」</td><td>Mac 的腾讯会议被唤起并填好会议号；手机提示「会议号已填好，请在 Mac 上点『加入会议』」，会议号在所有页面都遮蔽显示</td></tr>
<tr><td>🚀 想临时开个会</td><td>「快速创建一个腾讯会议」</td><td>Mac 上的腾讯会议被唤起并进入创建流程；手机只报告能核实的窗口结果</td></tr>
<tr><td>🎙️ 不想打字</td><td>轻点麦克风说一句</td><td>手机录音上传到 Mac，本机 Whisper 转成文字后再走同一条意图链路；录音不出电脑</td></tr>
<tr><td>🛑 想中途停下</td><td>点「停止」</td><td>当前执行中的任务被请求停止；已完成的动作不承诺撤销</td></tr>
</table>

## 🔁 核心：一句话到任务完成

```mermaid
flowchart LR
    A["📱 手机网页<br/>打字 / 轻点说话"] -->|提交指令| B["🧠 后端解析<br/>DeepSeek → 结构化意图"]
    B -->|建任务记录<br/>SQLite 持久化| C["⚙️ 确定性执行器<br/>Playwright / 腾讯会议"]
    C -->|状态与结果| D["📲 手机回查<br/>进度 · 结果 · 历史"]
    D -->|新指令| A
    D -->|紧急停止| C
```

三方各管一段，边界写死在规则里：

- **模型（DeepSeek）**只负责「听懂话」：把一句自然语言解析成结构化意图（动作、参数），不直接操作电脑界面，也决定不了要执行什么危险动作。
- **确定性代码**负责「把事做对」：意图校验、任务落库、工具执行、超时与有限重试、紧急停止、结果核对。搜索播放、加会/建会由代码按固定工具清单执行；未在清单内的对外或危险动作一律禁止。
- **你**负责判断和授权：在手机上下发指令即表示授权执行这两个场景；动作完成没有、结果对不对，由你在 Mac 和手机上亲眼核对。

## 🤖 里面的 agent 与确定性边界

<table>
<tr><th align="left" width="18%"><img src="assets/spacer.png" width="2000" height="1" align="left" alt="">环节</th><th align="left" width="44%">模型做什么</th><th align="left" width="38%">代码守住什么</th></tr>
<tr><td>指令解析</td><td>把一句话转成结构化意图 JSON，识别搜片、加会、建会或听不懂</td><td>Pydantic 校验输出；参数缺失或动作不支持时不执行并引导补充；解析失败有限重试，统一错误结构不泄露堆栈</td></tr>
<tr><td>语音转写</td><td>不经过模型：本机 Whisper small 在内存里转文字</td><td>限制 30 秒、5 MiB；取消、切页或退到后台即丢弃；转写文字才进入意图解析</td></tr>
<tr><td>搜片播放</td><td>不参与界面点击</td><td>Playwright 驱动本机 Chrome 搜索并打开视频；记录实际标题，不虚构播放进度</td></tr>
<tr><td>腾讯会议</td><td>不参与界面点击</td><td>用 URL scheme / AppleScript 唤起客户端；加入只填会议号不点加入；已有会议会阻止新建；会议号不写日志、不进截图</td></tr>
<tr><td>任务与恢复</td><td>不参与状态判定</td><td>任务存 SQLite，重启后仍可查询；刷新或断线按任务 ID 回查，不重复下发；历史仅保留最近 30 天</td></tr>
</table>

## 👀 先看效果

下面是本产品已验收链路的真实行为（本机演示环境）：

<table>
<tr><th align="left" width="20%"><img src="assets/spacer.png" width="2000" height="1" align="left" alt="">你说</th><th align="left" width="14%">意图</th><th align="left" width="66%">系统实际做的事</th></tr>
<tr><td>「找一下《流浪地球》并播放」</td><td>搜片</td><td>建任务 → 解析片名 → Mac 打开 Chrome 搜索并播放相关视频 → 手机显示完成和实际标题</td></tr>
<tr><td>「加入腾讯会议，会议码 1234」</td><td>加入会议</td><td>建任务 → 解析会议号 → Mac 唤起腾讯会议并填入号码 → 手机提示到 Mac 上点「加入会议」</td></tr>
<tr><td>「快速创建一个腾讯会议」</td><td>创建会议</td><td>建任务 → 解析动作 → Mac 唤起腾讯会议创建流程 → 手机报告可核实的窗口结果</td></tr>
<tr><td>轻点麦克风说上面任意一句</td><td>语音</td><td>手机录音 → 上传 Mac → 本机 Whisper 转写 → 同一条意图链路 → 手机显示结果</td></tr>
<tr><td>「帮我订张机票」</td><td>不支持</td><td>不执行；手机提示换个说法或补充，任务结束，不一直转圈</td></tr>
</table>

完整证据与截图在 `projects/灵犀/docs/evidence/`，每个阶段一份「照着做清单」和「是否表」。

---

## 🚀 快速开始

开始前准备：

<table>
<tr><th align="left" width="20%"><img src="assets/spacer.png" width="2000" height="1" align="left" alt="">准备</th><th align="left" width="28%">用来做什么</th><th align="left" width="52%">什么时候需要</th></tr>
<tr><td>Mac 电脑</td><td>运行后端、执行任务</td><td>始终需要；本机需安装 Chrome，并登录腾讯会议</td></tr>
<tr><td>模型 API Key</td><td>意图解析（DeepSeek）</td><td>执行真实指令时需要；只跑自动化测试不需要</td></tr>
<tr><td>手机</td><td>访问移动端网页、录音</td><td>演示和真机验收时需要；需和 Mac 在同一可信局域网</td></tr>
</table>

**1. 本机启动**

在仓库根目录打开终端：

```bash
cd projects/灵犀
backend/.venv/bin/python -m pip install -r backend/requirements.txt
(cd frontend && npm ci && npm run build)
node scripts/start.mjs
```

第一次构建后只需在产品目录运行最后一行 `node scripts/start.mjs`。启动器同时管理本机 API（`127.0.0.1:18001`）、正式站点（`127.0.0.1:3131`）、仅本机设备授权页（`127.0.0.1:3133`）和地址匹配时的手机 HTTPS 入口（`3443`）。终端按 Ctrl+C 一起停止。

**2. 打开页面**

- Mac 首页：<http://127.0.0.1:3131/>
- 手机：按启动器输出的局域网 HTTPS 地址访问，首次允许麦克风权限；遇到证书警告不要直接跳过。
- 使用前在 Mac 上确认：Chrome 可用、腾讯会议已登录、后端已获 macOS 辅助功能权限。

**3. 照着清单走一遍**

按 [阶段 3-3 照着做清单](projects/灵犀/docs/evidence/阶段3-3/照着做清单.md) 验证文字搜片、一键语音、会议填号/建会、紧急停止、历史与刷新恢复。

**4. 怎么验收**

在仓库根目录运行：

```bash
bash verify.sh 灵犀 阶段3-3
```

需要重跑真实冒烟时，在产品目录运行 `backend/.venv/bin/python scripts/smoke_history.py`（用独立临时库调用真实模型、打开 Chrome 搜片并核对播放、历史、重连和去重）；语音冒烟用 `smoke_voice.py`（需要 macOS 的 Tingting 语音和 ffmpeg，会调用正式转写接口与真实模型，不操作会议）。

> 本入口只用于可信局域网内单人演示，不用于公网。

## ⚙️ 配置模型

在 `projects/灵犀/backend/.env` 里填写（该文件已被 `.gitignore` 忽略，不会进仓库）：

```ini
MODEL_API_KEY=你的 DeepSeek Key
MODEL_BASE_URL=https://api.deepseek.com
MODEL_NAME=deepseek-chat
MODEL_TIMEOUT_SECONDS=30
MODEL_MAX_RETRIES=2
```

参考 `projects/灵犀/backend/.env.example`。无 Key 时服务也能启动，只是解析会失败（状态显示「解析失败」）；自动化测试不依赖 Key，重启验证脚本用临时数据库。

## 📁 产出放在哪

<table>
<tr><th align="left" width="24%"><img src="assets/spacer.png" width="2000" height="1" align="left" alt="">位置</th><th align="left" width="44%">内容</th><th align="left" width="32%">谁产出</th></tr>
<tr><td><a href="projects/灵犀/docs/PRD/PRD.md">docs/PRD/PRD.md</a></td><td>产品需求与原始终端截图转写</td><td>产品经理</td></tr>
<tr><td><a href="projects/灵犀/docs/项目状态.md">docs/项目状态.md</a></td><td>当前阶段、决策台账、待确认问题、线上资源、阶段历史</td><td>AI 维护</td></tr>
<tr><td><a href="projects/灵犀/docs/阶段文档/">docs/阶段文档/</a></td><td>技术适配声明、前端适配声明、各子阶段开发文档</td><td>AI</td></tr>
<tr><td><a href="projects/灵犀/docs/evidence/">docs/evidence/</a></td><td>每阶段证据包：照着做清单、是否表、自检输出、截图、脚本生成的冒烟记录</td><td>AI 与脚本；冒烟记录只能由脚本写</td></tr>
<tr><td><code>backend/</code></td><td>FastAPI 服务、意图解析、执行器、SQLite 数据访问</td><td>AI</td></tr>
<tr><td><code>frontend/</code></td><td>Next.js 正式前端（移动端优先）</td><td>AI</td></tr>
<tr><td><code>scripts/</code></td><td>启动器、真实冒烟、重启验证</td><td>AI</td></tr>
<tr><td><code>data/</code></td><td>运行时数据：`lingxi.db`、本机证书等（不进仓库）</td><td>服务自动生成</td></tr>
</table>

## ❓ 常见问题

**这是公网产品吗？** 不是。当前是本机演示版本，只用于可信局域网内单人使用：手机只访问指定可信 HTTPS 入口，仅允许一台已配对浏览器，重启需重配。D5 的邀请码与多用户隔离、云部署属于后续上线阶段，当前未开放公网。

**手机打不开或语音用不了？** 确认手机和 Mac 在同一可信网络，且启动器显示的地址与证书匹配；首次使用要在手机上允许麦克风权限。遇到 HTTPS 证书警告不要直接跳过。即使无法授权麦克风，也可以打字。

**语音会上传到云里吗？** 录音只上传到你这台 Mac，在本机内存里用 Whisper small 转写；转写后的**文字**才会进入 DeepSeek 的意图解析。取消录音、切页或退到后台会立即丢弃音频。

**会议号会被记下来吗？** 不会写进日志、地址栏、截图或历史记录；页面上凡显示会议号都会遮蔽。加入会议只帮你填好号码，不会替你点「加入会议」。

**任务中途重启或断网怎么办？** 任务记录存在 SQLite，重启后仍可按 ID 查出；手机刷新或断网重连会回查同一个任务，不会重复执行。任务因进程退出而中断时不会自动重做。

**点「停止」能撤销已完成动作吗？** 不能。停止是请求停止执行中的任务，已经完成的动作（比如已经打开的视频）不承诺撤销。

**搜片播放到什么程度？** 以实际打开的视频标题为准，未验证播放时只报告「已打开视频」，不显示虚构的封面或进度；不提供远程暂停、继续。

**历史能看多久？** 最近 30 天，全部视图每次多加载 20 条、最多 100 条，其他分类直接从最新 100 条筛选。

**要花钱吗？** 开发与演示阶段只有模型调用费用：意图解析一次约几厘钱，按 PRD 设定的月预算 10 元以内；语音转写用本机开源模型，不产生费用。

## 🗂 项目结构

<table>
<tr><th align="left" width="24%"><img src="assets/spacer.png" width="2000" height="1" align="left" alt="">位置</th><th align="left" width="76%">用途</th></tr>
<tr><td><a href="./AGENTS.md">AGENTS.md</a> · <a href="./CLAUDE.md">CLAUDE.md</a></td><td>开发规则卡与底线（Claude Code 通过 CLAUDE.md 引用）</td></tr>
<tr><td><a href="./开始看这里.md">开始看这里.md</a></td><td>产品经理操作手册（从想法到上线的完整流程）</td></tr>
<tr><td><a href="./verify.sh">verify.sh</a> · <a href="./kit.sh">kit.sh</a></td><td>阶段自检脚本与流程管家</td></tr>
<tr><td><a href="./docs/">docs/</a></td><td>共用手册（通用 / 前端 / 上线部署）、PRD 模板、参考代码</td></tr>
<tr><td><a href="./plugins/">plugins/</a></td><td>Claude Code 技术规范插件（可选）</td></tr>
<tr><td><a href="projects/灵犀/">projects/灵犀/</a></td><td>产品「灵犀」的全部代码与文档</td></tr>
<tr><td><a href="projects/灵犀/backend/">backend/</a></td><td>FastAPI 后端：`app/api` 路由、`app/services` 解析与执行、SQLite 持久化</td></tr>
<tr><td><a href="projects/灵犀/frontend/">frontend/</a></td><td>Next.js 前端：首页光球、任务详情、历史、录音与结果展示</td></tr>
<tr><td><a href="projects/灵犀/scripts/">scripts/</a></td><td>`start.mjs` 统一启动；`smoke*.py` 真实冒烟；`restart-check.sh` 重启验证</td></tr>
<tr><td><a href="projects/灵犀/data/">data/</a></td><td>运行时数据库、日志、本机证书（不进仓库）</td></tr>
</table>

## 📖 文档导航

<table>
<tr><th align="left" width="46%"><img src="assets/spacer.png" width="2000" height="1" align="left" alt="">我想…</th><th align="left" width="54%">看这里</th></tr>
<tr><td>用这个工具包做别的产品</td><td><a href="./开始看这里.md">开始看这里.md</a></td></tr>
<tr><td>启动并验证灵犀</td><td><a href="projects/灵犀/README.md">projects/灵犀/README.md</a></td></tr>
<tr><td>看灵犀做到了哪一步</td><td><a href="projects/灵犀/docs/项目状态.md">docs/项目状态.md</a></td></tr>
<tr><td>看需求原文</td><td><a href="projects/灵犀/docs/PRD/PRD.md">docs/PRD/PRD.md</a></td></tr>
<tr><td>看技术取舍与子阶段规划</td><td><a href="projects/灵犀/docs/阶段文档/技术适配声明.md">技术适配声明.md</a></td></tr>
<tr><td>看前端范围与验收边界</td><td><a href="projects/灵犀/docs/阶段文档/前端适配声明.md">前端适配声明.md</a></td></tr>
<tr><td>照清单验收某一阶段</td><td><a href="projects/灵犀/docs/evidence/">docs/evidence/</a></td></tr>
</table>

---

<div align="center">

MIT 许可证 · [LICENSE](./LICENSE)

</div>
