# 桌宠共居 · Pets Driven Home

> **简体中文** · [English](README.en.md)

Windows 桌面伙伴工具：把 Codex、Antigravity、DeepSeek Harness 的会话状态变成桌面角色，
也能给任意本机窗口配开屏、背景和专属桌宠。基于 young1the/pets-driven（Tauri 2 + React + ECS）。
支持 `--classic` 进入上游经典领养宿主。仅支持 Windows x64（Windows 11 实测）。

![共居室](docs/screenshots/home.webp)

| 客户端 | 伙伴 | 主题 |
| --- | --- | --- |
| Codex | 白龙娘 · 云阙 | 青碧 |
| Antigravity | 猫猫 · 星轨 | 星紫 |
| DeepSeek Harness | 鲸鱼娘 · 潮汐（OC「溟月」） | 海蓝 |

三位均为社区拟人，非官方角色。立绘与全身动作素材已内置在 `assets/portraits/`。

## 功能预览

**应用装扮**：开屏、背景、桌宠独立搭配，支持任意 `.exe` 和本地图片/视频素材。

![应用装扮](docs/screenshots/app-editor.webp)

- 新窗口开屏是可跳过浮层（`Esc` 跳过），不修改目标客户端文件。
- 自定义开屏支持常见图片和 MP4/WebM，2–15 秒，可铺满或完整显示。
- 背景分「整窗主题 / 仅对话」，浓度可调；可保存 `.lnk` 快捷方式，不写自启项。

**背景与小剧场**：风景只叠加到窗口平坦底色上，文字、代码块保持清晰。

![分栏背景](docs/screenshots/theme-split.webp)

![窗内小剧场](docs/screenshots/theatre-story.webp)

- 分栏优先把人物放进侧栏留白；切会话、看大图预览时保持挂载不闪断。
- 小剧场有幕间故事、接星星（满 5 颗送给桌宠）和三人合舞，默认静音可开声音。

**桌面互动与日常**：摸头、点道具、传星、拖放固定位置、右键邀请散步或午睡。

![桌面传星](docs/screenshots/star-pass.webp)

![她们的日常](docs/screenshots/daily-life.webp)

- 空闲伙伴会散步、折返跑或打盹；放近会击掌接力、追逐，累了坐下休息。
- 「桌面回忆」只存最近 12 段的场景顺序元数据，不录屏；专注模式暂停自动动作。
- 同类会话默认合并显示（上限 1–64），待确认和出错优先提示，一键筛选。

## 构建与运行

环境：Windows 10 2004+ / 11 x64、WebView2、VS C++ 生成工具、Rust MSVC、
Node 24 + pnpm 10、.NET 10 SDK，用 **PowerShell 7.2+（`pwsh`）** 执行。
三张立绘原图和 18 张全身动作图已内置，无需再下载素材或设环境变量。

```powershell
git clone https://github.com/Wulx2050/pets-driven.git
cd pets-driven
$env:CARGO_TARGET_DIR = Join-Path $PWD 'target/portable'
pwsh -NoProfile -File ./scripts/build-windows.ps1
& (Resolve-Path './release/Windows/桌宠共居.exe').Path
```

默认输出到 `release/Windows/`；`-SkipInstall` 跳过重装依赖，`-OutputDir` 改输出目录。
移动文件夹后请重建快捷方式，并保留 `native/` 与主程序同级。

| 参数（加在 exe 后） | 作用 |
| --- | --- |
| 无 / `--launch codex` | 打开共居室，或启动并聚焦 Codex（也可换 antigravity、deepseek） |
| `--tray` | 启动后直接进入系统托盘（可与 `--launch` 组合） |
| `--classic` | 进入上游经典领养宿主（`pdd` CLI 与 Hook 插件在此模式下使用） |

浏览器游乐场或开发调试（不打包）：

```powershell
pnpm install
pnpm dev:playground   # 浏览器模拟游乐场
pnpm dev              # Tauri 开发调试
```

## 验证与说明

测试：`pnpm check`、`pnpm typecheck`、`pnpm test`；Rust 测试见开发文档。
完整 Windows 集成测试、参数细节和隐私边界见 [开发文档](docs/DEVELOPMENT.md)。
应用自身不调用模型 API、不消耗额度；会话只读本地日志、不传正文，捕获画面不落盘。
构建产物与派生立绘已被 git 忽略，不要提交。

## 开源协议与素材版权

- **代码：MIT**（`LICENSE`），与上游代码作者一致：
  [young1the/pets-driven](https://github.com/young1the/pets-driven)、
  [okisooo/backdrop](https://github.com/okisooo/backdrop)。
- **立绘与角色：版权归原画作者，非商业使用、保留署名（不是 MIT）**：
  原画 **ZipZipPipe《大AI和小AI们》**，DeepSeek 角色「溟月」原作 **上善无形**。
  来源与授权直接引用 [ai-moe-persona](https://github.com/Wulx2050/ai-moe-persona) 及其
  `references/credits.md`（`lmy414/ai-chan-sheets` 设定补全为 CC BY-NC-SA 4.0）。
  仅限个人非商业使用、不得商用；转载或分享请保留原作者署名和上述来源链接。
- `assets/portraits/` 和 `docs/screenshots/` 中的角色配图按上述条款使用；
  无人物背景图与补全文本按 CC BY-NC-SA 4.0（`LICENSES/CC-BY-NC-SA-4.0.txt`）。
  上游 `LICENSE` 原文见 [LICENSE-ART](LICENSE-ART)，完整声明见 [NOTICE.md](NOTICE.md)。
  若权利方有异议，请联系处理。
