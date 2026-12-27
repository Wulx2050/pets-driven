# 桌宠共居 · Pets Driven Home

> **简体中文** · [English README](README.en.md)

[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-0078D6)](#构建与运行)
[![Code License](https://img.shields.io/badge/code-MIT-blue)](LICENSE)
[![Art License](https://img.shields.io/badge/art-非商业使用%20·%20保留署名-orange)](LICENSE-ART)

把 Codex、Antigravity、DeepSeek Harness 的会话状态变成桌面上有动作、有日常、会互动的伙伴；
也能给任意本机桌面窗口“换装”——配开屏、配背景主题、配专属桌宠。

本项目基于 [young1the/pets-driven](https://github.com/young1the/pets-driven)（Tauri 2 + React + 确定性 ECS）二次开发，
新增了默认的「共居室」宿主（`harness`）、Windows 原生背景合成器（`apps/backdrop`）、Live2D 模型编译与全身动作播放器。
传 `--classic` 参数仍可进入上游经典的“按工作目录领养桌宠”宿主。

![共居室主界面](docs/screenshots/home.webp)

三位主角与默认客户端的对应关系（更换应用里的桌宠形象不会断开内置客户端的会话状态读取）：

| 应用 | 伙伴 | 立绘原图来源（构建时本地读取，不进本仓库） | 形象与色彩 |
| --- | --- | --- | --- |
| Codex | 白龙娘 · 云阙 | `ai-moe-persona/assets/gpt.jpg` | 白裙龙角，青碧主题 |
| Antigravity | 猫猫 · 星轨 | `ai-moe-persona/assets/gemini.jpg` | 紫发猫娘，星紫主题 |
| DeepSeek Harness | 鲸鱼娘 · 潮汐 | `ai-moe-persona/assets/deepseek.jpg`（原始 OC「溟月」） | 蓝白女仆装鲸鱼娘，海蓝主题 |

三位均为社区二创拟人，不是厂商官方角色。素材版权与开源协议见文末[开源协议与素材版权](#开源协议与素材版权)：
**代码采用 MIT（与上游代码作者一致）；立绘版权归原画作者，仅限非商业使用、保留署名，相关设定补全部分按 CC BY-NC-SA 4.0（直接引用原作者仓库说明）。**

---

## 目录

- [功能与图文说明](#功能与图文说明)
- [隐私与运行边界](#隐私与运行边界)
- [架构概览](#架构概览)
- [构建与运行](#构建与运行)
- [验证与测试](#验证与测试)
- [目录结构](#目录结构)
- [开源协议与素材版权](#开源协议与素材版权)
- [来源与致谢](#来源与致谢)

---

## 功能与图文说明

### 1. 开屏动画：新窗口登场有仪式感

新打开的客户端窗口会播放一段**可跳过的浮层开屏**（按 `Esc` 立即跳过）。它只是覆盖在窗口上方的透明浮层，
**不修改目标客户端的任何安装文件或启动代码**。启动时已经存在的窗口安静接管，只有新出现的窗口播开屏。

![Codex 开屏与开场诗句](docs/screenshots/opening-codex.webp)

- 每位伙伴有自己的开场诗句（如「行到水穷处，坐看云起时」），并在后续对话状态与日常小动作里回响。
- 启动参数 `--launch codex` / `--launch antigravity` / `--launch deepseek` 会先启动或聚焦对应客户端；已运行则直接切回前台。
- 共居室卡片上的「预览开屏」可随时重看开屏，不会消耗模型额度，也不会发出真实请求。
- 托盘驻留：关闭主窗口最小化回托盘，双击托盘图标恢复，电源按钮彻底退出。再启动第二个副本会通过 Win32 事件唤醒原实例。
- `--tray` 参数直接以托盘模式启动。

### 2. 应用装扮：开屏、背景、桌宠独立搭配，还能加任意 .exe

在「应用装扮」里选择一个正在运行的顶层窗口，或用系统原生选择器挑选本机 `.exe`，即可为应用单独保存三项装扮：

- **开屏**：内置三位角色主题，或自定义本机素材（`PNG` / `JPEG` / `BMP` / `GIF` / `WebP` / `MP4` / `M4V` / `WebM`）。时长 2–15 秒可调，支持「铺满」裁切或「完整显示」，小窗或全屏。视频开屏静音播放。
- **背景**：三位内置主题（默认浓度 78%，最高 90%），或自定义图片 / 动图 / 视频做动态背景（静音循环；开启专注或关闭动效时自动退回静帧）。支持「也用于背景」把开屏素材一键复用，或「恢复内置」只还原单项。
- **桌宠**：选三位主角之一，或选本地 Petdex 外部宠物图集；也可以「三项都用同一角色」一键统一，或「恢复默认」。

![应用装扮编辑器](docs/screenshots/app-editor.webp)

![自定义本地视频/图片开屏](docs/screenshots/custom-splash.webp)

给自定义程序添加装扮后，还可以点右上角「保存启动快捷方式」生成独立的 Windows `.lnk`：

- 目标已打开时聚焦原窗口；未打开时直接以其工作目录启动（不附带应用参数）。
- 自定义程序通过不透明的本地 `profile ID` 与本程序关联；修改装扮后旧快捷方式自动生效，移除装扮后原快捷方式失效。
- 同名已有文件不会被覆盖；本功能**不写登录启动项、不改注册表自启**。需要额外命令行参数的启动器请继续用它自带的快捷方式，同时保持本程序在后台运行。
- 本地程序库只按**精确可执行文件路径**匹配，配置保存在 `preferences.json` 旁的 `programs.json` 中；不保存 shell 命令、文档标题或命令行参数。

![自定义主题合成效果](docs/screenshots/custom-theme.webp)

自定义背景合成时同样会保护前景文字、代码块、按钮和输入框的颜色与对比度。

### 3. 对话背景合成：铺满对话区，又不伤阅读对比度

`apps/backdrop` 原生合成器通过 Windows Graphics Capture（WGC）取帧，只把风景与立绘叠到纯色/平坦背景像素上，
前景文字、代码块和交互控件保持原样：

- 「整窗主题」给左侧导航、消息区和输入框统一配色；「仅对话」只装饰对话区域，保留客户端原生窗口外观。
- 立绘位置支持「自动 / 靠左 / 居中 / 靠右」与缩放。自动模式会采样两侧留白，优先把完整人物放进侧栏，只在留白足够时才换边；分栏时没有足够空位就只保留风景，不遮挡正文。
- 切换会话、打开图片预览、侧边宽图展开时背景保持挂载不闪断；遇到宽图预览会避开边缘或只保留与底色一致的干净区域。
- 资源预算：最多同时合成 **6 个窗口**，共享约 **1660 万物理像素**，第一个窗口优先；最小化的窗口保留桌宠但释放捕获预算。
- 限制：受保护内容（DRM）、权限高于本程序的管理员客户端、商店版宿主、独占全屏窗口，以及纯色面积太小或不支持的布局可能无法显示背景。若公司或环境有截屏策略要求，可在偏好设置中单独关闭背景合成（捕获帧只在内存处理，绝不落盘保存）。

![分栏模式下的背景与人物摆放](docs/screenshots/theme-split.webp)

### 4. 窗内小剧场：在对话区里看番、接星星、三人合舞

右键桌宠选择「窗内小剧场」，或在「应用装扮」预览区点「小剧场」，就能在对话区域上方打开一段演出：

![窗内视觉小说小剧场](docs/screenshots/theatre-story.webp)

- **幕间故事**：视觉小说式立绘舞台与对白，点角色或对白上方的回话选项接下文，可隐藏对白纯看演出。
- **接星星**：小星星进入窗口，接满 5 颗后点「送给桌宠」，星星会飞到邀请你的那只桌宠手里；开启「相互嬉戏」时伙伴们也会接力。
- **一起跳舞 / 三人合舞**：可请她独舞，或邀请另外两位同台演出「星光三重奏」。舞曲默认静音，点右上角扬声器开启；关闭动态效果时可以逐拍查看舞步。

![三人合舞「星光三重奏」](docs/screenshots/theatre-dance.webp)

小剧场规则：

- 想在真实客户端里演出，需要启用桌宠和背景，退出专注模式与鼠标穿透，并保持目标窗口在前台；同类会话合并时使用当前前台窗口，角色随该窗口的对话背景变化。
- 普通自定义应用只在「应用装扮」预览区内演示，不在其窗口弹小剧场。
- 按 `Esc`、点右上角关闭、切换窗口，或移动/调整窗口大小、闲置约两分钟后，窗内演出自动结束，不影响原应用运行。

### 5. 桌面互动、全身动作与无人值守日常

桌宠平时住在桌面工作区上，可以拖放、抚摸、叫去玩，也会自己找乐子。

![桌面传星互动](docs/screenshots/star-pass.webp)

- **传星**：在共居室点击角色或在桌面右键可发起传星，星光沿固定时钟在角色手部锚点间飞行；桌面和预览使用同一套轨迹，拖动或按 `Esc` 结束。
- **触摸与道具**：来回轻抚头部、点击她身边的小球/星星/鲸尾会有不同反应；右键菜单可摸头、扔球、追逐打闹、律动、坐下或小睡。
- **拖动与锚点**：拖动结束的位置成为她的新住处；右键「恢复自由活动」或在偏好设置一键解除全部固定。`Esc` 取消进行中的拖动。
- **鼠标穿透**：开启后不挡鼠标操作，若再想关闭，从托盘图标打开共居室或偏好设置即可恢复。
- **双击回应用**：双击绑定的伙伴切回对应客户端窗口（无法替你切换客户端内部的私有标签页）。

在「她们的日常」页可以回放片段、近看基础动作，或查看本机的「桌面回忆」：

![她们的日常画廊](docs/screenshots/daily-life.webp)

**动作分两套（可独立工作）**：

1. **站姿 Live2D（默认自带）**：原比例立绘生成的 MOC3 模型，每个模型 12 组 `motion3` 动作（共 36 组），优先用 WebGL2 渲染，没有 WebGL 的设备自动退回 CPU 三角光栅化。同一 webview 内每个角色共享一个模型实例，不同演员在同一时钟下各自求值姿态。
2. **全身逐帧动作（可选本地增强）**：走/跑循环、蹲坐卧、击掌与闪避等大幅轮廓变化使用注册过的全身动作画（每角色 6 张图集），由运行时播放器按移动距离和足底/手掌位置做步幅对齐，**不写进导出的 MOC3 文件**。仓库出于版权与体积考虑不包含这 18 张 PNG；本地没有整套动作画时，自动使用站姿 Live2D 手势完成互动。

![三人全身动作总览（本地可选动作画示例）](docs/screenshots/fullbody-poses.webp)

**无人值守调度**（观景台与桌面共用 `apps/desktop/src/harness/routines` 时间线）：

- 调度依据：谁空闲、在哪块显示器、相互距离、本地时间、近期搭档；历史记录只放在内存中。**不读屏、不录音、不发网络请求、不写用户活动日志**。
- 动作编排：独处散步、短跑折返、坐下休息、趴着睡觉；两三位空闲伙伴靠近时会跑过来击掌、转身追逐，累了坐下歇脚或三人一起打盹。独处和短跑也消耗精力，还会有伙伴走过去陪睡着的人坐一会儿。
- 后续小故事：一次互动可能引出后续邀约——猫猫试着把泡泡吹回给鲸鱼、鲸鱼分享午餐等；没被回应的邀请会自然过期。
- **桌面回忆只记文字元数据、绝不录屏**：只在 WebView2 本地存储保留最近 **12 段**已完成桌面片段的场景标识、角色顺序、左右座次和完成时间，回看时用同一套场景函数重新演出。可暂停或清空；查看示例和中途打断都不会写入。

**专注模式（Quiet mode）**：独立于窗口可见性和鼠标穿透，开启后暂停自动入场、自动搭话、走动与嬉戏，但保留状态角标、手动互动和传星。全场同一时刻只有一条自动气泡拥有发言权，你的手动操作永远优先。

### 6. 会话状态与多开管理

同一项目开很多个终端/窗口时，桌宠不会瞬间占满屏幕：

| 机制 | 行为 |
| --- | --- |
| 默认合并 | 每类客户端默认显示 1 只有效槽位，标签显示合并数量，待确认和出错的会话优先提示 |
| 快速展开 | 右键角色或共居室点「展开」可快速显示同类，快捷最多 6 只；合并计数和注意力徽标同步更新 |
| 自定义上限 | 偏好设置可统一或按类型设置 1–64 只可见上限；超出的溢出计数归到首个槽位 |
| 注意力筛选 | 「待输入 / 出错」直接筛选，24 行分页；点击在场伙伴的待处理提示一键跳到受影响会话 |
| 会话识别键 | 新窗口以 `provider + PID + HWND` 标识；有会话活动后优先用 `provider + 原生会话 ID`。**文件夹路径和窗口标题绝不作为路由键** |
| 生命周期 | 同一窗口可对应多个会话；短暂窗口替换有 3.5 秒宽限；脱离窗口且无新活动的会话约 30 分钟自动退场 |

会话状态读取完全在本机完成（`src-tauri/src/harness/readers.rs`，文件变更通知 + 周期扫描 + 有界读取）：

- **Codex**：`CODEX_HOME/sessions/**/rollout-*.jsonl`（默认 `~/.codex`）
- **DeepSeek Harness**：`DSH_HOME/sessions/**/session.*.jsonl`，支持拼接的 Zstandard 压缩帧（默认 `~/.dsh`）
- **Antigravity**：对 `GEMINI_HOME/antigravity/conversation_summaries.db` 做**只读**元数据查询（默认 `~/.gemini`）

子代理会话会被识别并过滤，未知日志格式直接跳过。提示词正文、模型回复、文件路径和原生会话 ID **不会放进 WebView 快照**。
默认的「共居室」宿主直接读上述本地日志，**不会启动经典模式的本机 Hook HTTP 服务**；上游 Hook 插件只在你运行 `--classic` 宿主时使用。

---

## 隐私与运行边界

- **不替你调用模型**：应用本身不请求任何 LLM API。「三人同屏」只是本地预览演出，不消耗任何模型 token 或额度。
- **不修改目标客户端**：开屏是独立浮层，背景是窗口合成，主题是视觉叠加。移除装扮或退出本程序后，目标应用安装目录没有任何改动。
- **窗口捕获只在内存**：`apps/backdrop` 使用 WGC 捕获和透明合成，控制管道里不含窗口标题、会话 ID 或文字内容，**捕获帧不写入磁盘、不上传**。涉及屏幕捕获合规要求的环境可关闭「对话背景」开关，或设置 `PETS_DRIVEN_CPU=1` 强制使用 CPU 路径排查显卡兼容问题。
- **位置与输入安全**：命中区域只跟踪角色不透明像素，松手立即恢复点击穿透，并配有一个独立的 1.3 秒原生看门狗，异常时强制释放鼠标捕获。
- **外部宠物图集有边界**：只读取本机 `PETDEX_HOME/pets/<slug>`（默认 `~/.petdex`）或 `CODEX_HOME/pets/<slug>` 下的 `pet.json` + PNG/WebP 图集，支持 8 列 × 9 或 11 行；11 行扩展图集的末两行按 16 个顺时针注视方向（从北开始）解释（注意 Petdex 标准本身不强制这一解释）。加载前检查路径包含关系、文件类型、尺寸和几何参数；不支持自定义脚本插件或远程下载。
- **设置位置**：共居室配置保存在 Tauri 标识 `local.petsdriven.harnesshome` 对应的系统配置目录下；`--classic` 经典宿主的领养状态使用 `com.petsdriven.desktop/state.v1.json`（跨进程文件锁，可配合 `pdd` CLI 安全并发读写）。

---

## 架构概览

```mermaid
flowchart LR
  subgraph Clients["被陪伴的本机窗口"]
    C1["Codex"]
    C2["Antigravity"]
    C3["DeepSeek Harness"]
    C4["任意自定义 .exe"]
  end

  subgraph Native["src-tauri（Rust / Win32）"]
    W["窗口发现与身份键<br/>provider+PID+HWND"]
    R["readers.rs 会话读取器<br/>jsonl / zstd / sqlite 只读"]
    P["programs / 生命周期 /<br/>指针租约 / 合成管道"]
  end

  subgraph Web["WebView2 前端（apps/desktop/src/harness）"]
    H["共居室 / 应用装扮 /<br/>会话页 / 她们的日常"]
    S["共享场景与开屏队列<br/>routines / stage / rig"]
    L["Live2D（Purism WASM）<br/>+ 全身动作播放器"]
  end

  subgraph Bg["apps/backdrop（C# .NET 10）"]
    Cap["Windows Graphics Capture"]
    Comp["D3D11 合成器（或 CPU）<br/>平坦区检测 + 前景保护"]
  end

  C1 --> R
  C2 --> R
  C3 --> R
  C1 --> W
  C2 --> W
  C3 --> W
  C4 --> W
  W --> P
  R --> H
  P <--> S
  S --> H
  S --> L
  S -->|私有本地管道：仅位置与参数，无文本| Bg
  Cap --> Comp
  Bg -->|立绘与风景叠到平坦像素| C1
  Bg --> C2
  Bg --> C3
```

经典模式（`--classic`）则走 `packages/pet-engine`（纯确定性 ECS，不含 `Math.random`/`Date.now`/DOM）、
`crates/pets-driven-*`（状态仓储与跨进程文件锁）、`pdd` CLI 和 `plugins/pets-driven`（Claude Code / Codex 钩子，
通过 `127.0.0.1:43187` 本机回环入口转发事件）。

---

## 构建与运行

本项目仅在 **Windows 11 x64** 实机验证；合成器目标系统为 Windows build **19041（Windows 10 2004）** 及以上，未在其他操作系统验证。

### 0. 准备工具链

请使用 **PowerShell 7.2+（`pwsh`）** 执行构建脚本：

- Windows 10 2004+ / Windows 11 x64，已安装 **WebView2 Runtime**（Windows 11 通常自带）
- **Git for Windows**
- **Visual Studio C++ 生成工具** 与 **Windows SDK**
- **Rust MSVC 工具链**（实测 Rust 1.94；默认 `x86_64-pc-windows-msvc`）
- **Node.js**（实测 Node 24.13）与 **pnpm**（实测 pnpm 10.32.1，`package.json` 已声明 `packageManager`）
- **.NET 10 SDK**（实测 10.0.405；用于编译自包含的 `HarnessBackdrop.exe`）
- 跑 Windows 集成测试另需 **Python 3.12**，并执行 `python -m pip install -r tests/windows/requirements.txt`（含 Playwright 和 zstandard）

### 1. 获取三张立绘原图（必做）

原图不在本仓库内，直接克隆原作者发布的 `ai-moe-persona` 仓库即可：

- 仓库地址：**<https://github.com/Wulx2050/ai-moe-persona>**（许可见该仓库，署名详情见其 `references/credits.md`）
- 需要其中三个文件：`assets/gpt.jpg`、`assets/gemini.jpg`、`assets/deepseek.jpg`

任选一种放置方式：

**方式 A：克隆到 Codex 技能默认目录（无需设环境变量）**

```powershell
git clone https://github.com/Wulx2050/ai-moe-persona.git "$HOME/.codex/skills/ai-moe-persona"
```

**方式 B：克隆到任意位置，再用环境变量指向它的 `assets` 目录**

```powershell
git clone https://github.com/Wulx2050/ai-moe-persona.git D:\src\ai-moe-persona
$env:AI_MOE_PERSONA_ASSETS = 'D:\src\ai-moe-persona\assets'
```

默认查找顺序是：环境变量 `AI_MOE_PERSONA_ASSETS` 优先，其次是 `CODEX_HOME/skills/ai-moe-persona/assets`
（未设 `CODEX_HOME` 时 `CODEX_HOME` 取 `$HOME/.codex`）。

> **关于 SHA-256 校验**：`apps/desktop/scripts/portraits.mjs` 会严格比对这三张 JPG 的 SHA-256，只接受精确版本的原图，
> 防止抠图蒙版坐标对错位。经实测，`ai-moe-persona` 提交 **`be25e3fbdf4d7f64a7c48a9bb1ed8f394f43e8ea`** 的三张原图与脚本内置哈希**完全一致**。
> 如果未来上游仓库替换图片导致报 `Unrecognized ai-moe-persona original`，检出该提交即可：
> `git -C <你的ai-moe-persona目录> checkout be25e3fbdf4d7f64a7c48a9bb1ed8f394f43e8ea`。
>
> **注意**：`apps/desktop/vite.config.ts` 在每次启动 Vite（`pnpm dev`、`pnpm dev:playground`、`pnpm test` 中的 vitest、打包构建）时
> 都会调用 `portraits.mjs` 和 Live2D 编译脚本，因此这些命令都必须先放好原图。原图派生出的透明立绘与模型写入已被 git 忽略的
> `apps/desktop/public/portraits/`，**请勿提交或对外分发这些派生文件**。

### 2.（可选）全身逐帧动作图说明

仓库不包含 `apps/desktop/public/portraits/movement/` 下的 18 张全身动作 PNG。对绝大多数体验和构建而言**它们是可选的**：

- **完全没有这套目录**（`src` 和打包暂存目录都不存在）：`scripts/movement.mjs` 只打印警告并跳过，使用站姿 Live2D 模型完成站立、手势与日常演出。
- **放了一整套匹配的 18 张**：文件名和 SHA-256 必须与 `apps/desktop/scripts/movement.mjs` 中的 `expected` 列表完全一致（这些图与 `body/frames.ts` 的足底/关节配准坐标绑定），此时解锁完整走路/奔跑/坐卧/击掌动作。
- **只放了一部分，或图片哈希对不上**：构建会**主动失败**并报出具体文件名，这是刻意设计，避免肢体错位或新旧图集混用。不要只用同名同尺寸但来源不同的图片替换。

导出的 `Live2D/*.model3.json` 模型包只包含站姿 MOC3 与 12 组 `motion3`，全身逐帧动作由程序内置播放器播放。
编译产物也可用第三方宿主 [Mocari](https://github.com/Eatgrapes/Mocari) 0.4.3（提交 `5037e718`）做过独立兼容验证：全部 36 段动画、每段 23 个内部采样点均产生有限且变化的顶点坐标（桌面应用本身不附带 Mocari，其他外部编辑器兼容性需自行逐宿主确认）。

### 3. 打包便携版（推荐）

在本仓库根目录（`pets-driven/`）用 PowerShell 7 执行：

```powershell
# 让独立构建目标目录与日常开发产物隔离（后续阶段构建请保持同一变量）
$env:CARGO_TARGET_DIR = Join-Path $PWD 'target/portable'

# 首次完整构建（含冻结 pnpm 安装、Web 资源构建、Rust 宿主编译、.NET 合成器发布）
pwsh -NoProfile -File ./scripts/build-windows.ps1

# 运行
& (Resolve-Path './release/Windows/桌宠共居.exe').Path
```

常用参数：

- `-SkipInstall`：第一次安装过依赖之后再次构建时跳过 `pnpm install`。
- `-OutputDir 'D:\MyBuild\PetsDriven'`：指定输出目录；默认是仓库内的 `release/Windows/`（已写入 `.gitignore`）。
- `-StageOnly`：只把已经编译好的产物复制/打包到输出目录（必须与当前 release 构建产物匹配时才使用）。

构建产物说明：

```text
release/Windows/
├── 桌宠共居.exe          # 主程序（Tauri + WebView2，带 tauri/custom-protocol）
├── native/               # HarnessBackdrop.exe 合成器及立绘资源（必须与主程序保持同级！）
├── Live2D/               # 三套运行模型包（.model3.json、纹理、12 组 motion3、来源记录）
├── licenses/             # MIT 协议、模型编译器、Purism Core、.NET 运行时许可
├── 启动/                 # 三个内置客户端启动快捷方式（Codex / Antigravity / DeepSeek Harness.lnk）
└── 使用说明.txt          # 随包中文使用手册
```

注意：脚本生成的 `.lnk` 指向当前目录的**绝对路径**，移动整个文件夹后请在共居室里重建快捷方式或重新生成。
没有安装器、没有注册表自启项，也不注册任何系统服务。第三方 `.NET` 运行时许可文件来自本机 NuGet 缓存。

### 4. 日常运行参数

| 命令（在 PowerShell 中） | 效果 |
| --- | --- |
| `.\release\Windows\桌宠共居.exe` | 正常启动进入共居室，自动发现并接管已打开的客户端窗口 |
| `.\release\Windows\桌宠共居.exe --launch codex` | 启动（或聚焦已运行的）Codex，新窗口播开屏；`--launch` 可换 `antigravity` / `deepseek` |
| `.\release\Windows\桌宠共居.exe --tray` | 启动后直接藏入系统托盘（参数可与 `--launch` 组合，如 `--tray --launch deepseek`） |
| `.\release\Windows\桌宠共居.exe --classic` | 打开上游经典宿主（按工作目录领养桌宠、`pdd` CLI、Hook 转发、宠物商店目录） |

`Esc` 跳过正在播放的开屏。关闭主窗口会回到托盘，点界面电源按钮才真正退出。多显示器下伙伴分布在各工作区上。

### 5. 开发模式调试（不打包）

确认已放好第 1 步的三张 JPG（并设置 `$env:AI_MOE_PERSONA_ASSETS` 如果你没放在默认路径）：

```powershell
pnpm install

# 浏览器里的模拟游乐场（最快预览 ECS 桌宠行为，仍需原图供 Vite 生成派生立绘）
pnpm dev:playground

# Tauri 开发模式（共居室默认宿主）；beforeDevCommand 会编译 pdd CLI 并启动 Vite
pnpm dev

# Tauri 开发模式下直接启动经典宿主（-- 之后第二个 -- 传给应用本体）
pnpm --filter pets-driven exec tauri dev -- -- --classic
```

构建出的模型文件生成后，可运行独立审计脚本核对 MOC3 结构、参数极值、动作关键帧、顶点绕序和回位静止：

```powershell
node apps/desktop/scripts/live2d/audit.mjs
```

---

## 验证与测试

### 静态检查与单元测试

```powershell
pnpm check                 # Biome lint + 格式检查（不需要立绘原图）
pnpm typecheck             # 全工作区 TypeScript 类型检查（不需要立绘原图）
pnpm test                  # 各包测试 + scripts/*.test.mjs + 插件测试（desktop vitest 会跑 Vite，需要立绘原图）
cargo test --locked --release --workspace
```

### Windows 桌面集成测试（需要交互式桌面）

下面脚本中的 `$env:TEST_APP` 路径与默认便携构建输出一致：

```powershell
python -m pip install -r tests/windows/requirements.txt
$env:TEST_APP = (Resolve-Path './release/Windows/桌宠共居.exe').Path

# —— 不依赖本地 18 张全身动作图的测试 ——
python -B tests/windows/desktop.py
python -B tests/windows/scale.py
python -B tests/windows/mixed.py
dotnet publish tests/windows/HarnessFixture/HarnessFixture.csproj -r win-x64 -c Release --self-contained false -p:AssemblyName=PaperDemo -o target/office
python -B tests/windows/programs.py
$env:PETS_DRIVEN_PARK = '1'
try {
    cargo test --locked --release -p pets-driven --lib opens_headless_paper_from_a_saved_profile -- --ignored --test-threads=1
} finally { Remove-Item Env:PETS_DRIVEN_PARK }
dotnet run --project tests/windows/Backdrop.Tests -c Release -- ./release/Windows/native/portraits target/document-proof
python -B tests/windows/tray.py
dotnet publish tests/windows/HarnessFixture/HarnessFixture.csproj -c Release -r win-x64 --self-contained true -o target/fixture
python tests/windows/compose.py
$env:PETS_DRIVEN_CPU = '1'
try { python tests/windows/compose.py } finally { Remove-Item Env:PETS_DRIVEN_CPU }

# —— 以下两项需要本机放好第 2 节所述的 18 张全身动作图，否则会因缺少 movement/*.png 断言失败 ——
python -B tests/windows/daily.py
python -B tests/windows/movement.py
```

各测试覆盖内容与注意事项：

- **环境要求**：必须在可交互的真实 Windows 桌面上运行，不要最小化远程会话窗口；跑 `compose.py` 等窗口合成测试时保持其他窗口远离测试窗口。Python 测试通过回环调试端口**只连接测试自己拉起的子进程**。
- `desktop.py`：隔离会话日志根目录，使用合成的 6 会话负载测试开屏、状态与窗口绑定。
- `scale.py`：1 万条合成会话同组时的注意力筛选、24 条分页与展开。
- `mixed.py`：3 个原生读取器混合 3,000 个 Codex、4,000 个 Antigravity、3,000 个 DeepSeek 会话，检查 3 个可见演员与从汇总告警直达对应行的过渡。
- `programs.py`：通过应用装扮编辑器注册一个独立的离屏 Windows 测试进程，检查路由、原生捕获、新窗口、合并、移除和重启；通过 Windows Script Host 回读真实 `.lnk`，并测试无窗口模式下的进程拉起与参数个数。
- `Backdrop.Tests`：用内存文档验证前景颜色保留、自动人物落位、不支持的表面。
- `tray.py`：在应用初始关闭、隔离日志根目录下测试真实单实例锁、托盘启动与被动窗口发现。
- `compose.py`：用本地合成聊天窗口检查前景文字保留、图像覆盖范围、鼠标穿透和最小化/恢复；默认走 D3D11，设置 `PETS_DRIVEN_CPU=1` 再验一次 CPU 合成路径。
- 可选的**本机只读探针**（会读取当前用户真实安装的客户端日志格式与宠物清单，仅用于诊断本机适配情况）：

  ```powershell
  cargo test --release --locked -p pets-driven --lib installed_ -- --ignored --nocapture
  ```

---

## 目录结构

| 路径 | 职责 |
| --- | --- |
| `apps/desktop/src/harness/` | 共居室、应用装扮、她们的日常、会话列表、小剧场、开屏队列、立绘 rig 与全身步态 |
| `apps/desktop/src-tauri/src/harness/` | Win32 窗口发现、会话键关联、日志读取器 `readers.rs`、本地程序库 `programs/`、合成管道与指针租约 |
| `apps/desktop/scripts/` | `portraits.mjs` 原图校验与抠图、`live2d/` MOC3 与动作编译及审计、`movement.mjs` 动作图校验 |
| `apps/backdrop/` | C# / .NET 10 Windows 背景合成器（WGC 捕获、D3D11/CPU 合成、覆盖窗口、本地媒体处理） |
| `crates/` | Rust 工作区核心：`pets-driven-core`（状态模型）、`-fs`（文件锁仓储）、`-git`（worktree）、`-protocol`、`-cli`（`pdd`） |
| `packages/` | `pet-engine`（确定性 ECS）、`design-system`（组件与令牌）、`i18n`（多语言） |
| `pets/` | 上游 6 只内置宠物定义与图集（源文件，改完跑 `pnpm sync-pets` 同步到各应用 public） |
| `plugins/pets-driven/` | Claude Code / Codex 生命周期 Hook 桥接插件（供 `--classic` 宿主使用） |
| `scripts/build-windows.ps1` | 便携 Windows 一键构建与打包脚本 |
| `tests/windows/` | Windows 原生桌面与合成集成测试（Python + .NET 测试夹具） |
| `docs/screenshots/` | README 配图（全部由合成测试数据生成，不含真实用户信息） |

上游架构更多细节见 `ARCHITECTURE.md`、`CONTEXT.md` 与各级 `AGENTS.md`（其中描述的是上游 ECS / 经典宿主部分；本仓库不含上游营销站 `apps/web`）。

---

## 开源协议与素材版权

本仓库采用**代码与美术分离授权**，协议与各自原作者保持一致：

### 代码 — MIT

- 本仓库代码以 **MIT License** 发布，与上游代码作者协议一致，全文见 [`LICENSE`](LICENSE)。
  - 桌面框架、ECS、工具链与内置图集源自 [`young1the/pets-driven`](https://github.com/young1the/pets-driven/tree/50aa7236c605184e7a019d17175914b08554e92e)（MIT，`LICENSE`）。
  - 背景合成器 `apps/backdrop` 改编自 [`okisooo/backdrop`](https://github.com/okisooo/backdrop/tree/008e67c6f7dad4908e3c50d5ec4e11df86227cc1)（MIT，见 [`apps/backdrop/LICENSE`](apps/backdrop/LICENSE)，Copyright OKISO）。
  - MOC3 二进制布局改编自 [`live2d-autorig-claude`](https://github.com/realwandering/live2d-autorig-claude)（提交 `9c214235`，MIT，Copyright henceketh，见 [`apps/desktop/scripts/live2d/LICENSE`](apps/desktop/scripts/live2d/LICENSE)）。
  - 浏览器 Live2D 运行时采用 [Purism Core 1.1.0](https://github.com/SakuraMotion/PurismCore/releases/tag/v1.1.0) 单文件 WASM 版（MIT，Copyright Sakura Motion Project，见 [`apps/desktop/public/purism/LICENSE`](apps/desktop/public/purism/LICENSE)）。
- **MIT 许可只覆盖代码，不覆盖任何角色立绘与美术图。**

### 立绘与角色形象 — 版权归原画作者，仅限非商业使用、保留署名（与原作者保持一致）

原图和立绘的授权范围严格按原作者仓库的说明执行，本仓库不替原作者做额外授权：

- **来源仓库直接引用**：[`Wulx2050/ai-moe-persona`](https://github.com/Wulx2050/ai-moe-persona)
  - 构建时读取的三张原图：`assets/gpt.jpg`、`assets/gemini.jpg`、`assets/deepseek.jpg`（来自你自己克隆的本地副本）。
  - 来源与授权记录：该仓库的 [`references/credits.md`](https://github.com/Wulx2050/ai-moe-persona/blob/main/references/credits.md) 和 [`LICENSE`](https://github.com/Wulx2050/ai-moe-persona/blob/main/LICENSE)（**全文已逐字收录在本仓库 [`LICENSE-ART`](LICENSE-ART) 中**）。
- **原画与角色署名（转载请保留）**：
  - 白龙娘（GPT 娘）、猫猫（Gemini 娘）、DeepSeek 娘立绘原画：**ZipZipPipe《大AI和小AI们》**（[B 站主页](https://space.bilibili.com/4168597)）；
  - DeepSeek 娘的原始 OC「**溟月**」作者：**上善无形**（由 ZipZipPipe 改造为蓝白女仆鲸鱼娘形象）；
  - 相关设定板整理来源：[`lmy414/ai-chan-sheets`](https://github.com/lmy414/ai-chan-sheets)（**CC BY-NC-SA 4.0**）；其他社区署名见上方 `credits.md`（含 `@甶丶`、`@Immyxxr`、B 站「识知不失智」等）；
  - 三位均为**社区二创拟人，非 OpenAI / Google / DeepSeek 官方角色**。
- **授权范围与使用条件（重要，摘自原仓库声明）**：
  1. `ai-moe-persona` 作者本人整理的**文字部分**（`SKILL.md`、`README.md`、`references/` 文本等）按 **CC BY-NC-SA 4.0** 授权；`ai-chan-sheets` 设定补全部分同样为 **CC BY-NC-SA 4.0**（署名、非商业、相同方式共享，官方全文见 [`LICENSES/CC-BY-NC-SA-4.0.txt`](LICENSES/CC-BY-NC-SA-4.0.txt)）。
  2. `assets/` 下的**立绘原图与角色形象权利归各原作者所有**，不在该文字许可范围内，原仓库明确声明**不代替原始作品权利人的授权**、仅按来源收录。
  3. 立绘的实际使用规则与原作者保持一致：**仅限个人、非商业使用，不得商用；转载或外传时请保留原作者署名与来源说明**。
- **本仓库内视觉内容的授权边界**：
  - **不含人物的背景风景插画**（`apps/desktop/public/scenes/*.png`、`apps/desktop/src/harness/observatory.png`）：由本仓库按 **CC BY-NC-SA 4.0** 提供。
  - **`docs/screenshots/` 中的说明配图**（含上述角色形象，均截自合成测试场景）：仅作**非商业的文档说明与展示**之用；转载分享时必须保留上述原画作者署名并注明来源仓库，不得商用，其中角色权利仍归原画作者所有。
- **仓库不存放原始立绘与模型**：本仓库刻意不提交原图 JPG、派生透明立绘 PNG、MOC3 模型、全身动作 PNG 或打包二进制（均已加入 `.gitignore`）。每位构建者按上文步骤从 `ai-moe-persona` 获取原图并在本地生成派生文件。若原作者或原始权利方认为不妥，请联系处理。

更完整的逐项署名与来源说明请阅读 [`NOTICE.md`](NOTICE.md)。第三方外部来访宠物图集的版权归各自作者所有。

---

## 来源与致谢

感谢以下开源项目和社区作品提供的基础与灵感（构建和运行均不依赖本仓库以外的参考代码目录）：

| 项目 | 参考修订 | 用途与许可 |
| --- | --- | --- |
| [young1the/pets-driven](https://github.com/young1the/pets-driven/tree/50aa7236c605184e7a019d17175914b08554e92e) | `50aa723` | 桌面壳、ECS、工作区包与 `pdd` CLI，MIT（`LICENSE`） |
| [okisooo/backdrop](https://github.com/okisooo/backdrop/tree/008e67c6f7dad4908e3c50d5ec4e11df86227cc1) | `008e67c` | 改编的背景合成器，MIT（`apps/backdrop/LICENSE`） |
| [crafter-station/petdex](https://github.com/crafter-station/petdex/tree/917ede68d558e80330a3bb09261c73e349941d47) | `917ede6` | 外部宠物图集规格与注视方向约定 |
| [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness/tree/22f5e5ba5fe4990824a6d5101e75d752763d9ac0) | `22f5e5b` | 会话持久化与桌面生命周期格式参考 |
| [myunwang/LLMPET](https://github.com/myunwang/LLMPET/tree/ad74008579c3f262057e8841294b281dcf2fb199) | `ad74008` | 日志监视器参考 |
| [addrun/codex-startup-animation](https://github.com/addrun/codex-startup-animation/tree/98caed6ce28da2aa16889e82936e2a5187aef9c6) | `98caed6` | 开屏流程参考 |
| [yushua0808-cpu/dragon-codex-boot](https://github.com/yushua0808-cpu/dragon-codex-boot/tree/c63a203e5857e85fb3c8a9891eddb570e7a27b54) | `c63a203` | 启动序列参考 |
| [Wulx2050/ai-moe-persona](https://github.com/Wulx2050/ai-moe-persona) | 素材仓库（实测 `be25e3f`） | 三位主角原图来源（立绘权利归原画作者，非商业使用保留署名，文字与 `ai-chan-sheets` 设定补全为 CC BY-NC-SA 4.0）；原画 ZipZipPipe，「溟月」原 OC 上善无形 |
| [live2d-autorig-claude](https://github.com/realwandering/live2d-autorig-claude) / [Purism Core](https://github.com/SakuraMotion/PurismCore) | `9c214235` / `v1.1.0` | MOC3 二进制布局参考与单文件 WASM 运行时，均 MIT |

README 中的所有截图均由自动化测试使用合成聊天数据在隔离环境中生成，不包含任何个人桌面、真实会话或本机路径信息。
