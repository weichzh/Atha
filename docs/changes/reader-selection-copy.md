# 修复正文选区复制

## Status

implemented

## Problem

Android 正文工具条的「复制」走 WebView Clipboard API，而应用响应的 `Permissions-Policy` 禁用该 API。桌面原生剪贴板已有独立通路。

## Scope

仅修复正文选区复制及必要接线。保留桌面原生与浏览器 demo 入口、Android 原生手柄、其他输入框与菜单行为；不改书籍信任、CSP、定位或存储，不提前实现标注、翻译、菜单重设计或冷开。

## Architecture Impact

present

- Design purpose: 正文选区复制在 Android 通过现有 Tauri 原生剪贴板 adapter 写入纯文本。
- Drivers / quality scenarios: 触屏选中后直接点击「复制」，粘贴得到本次选择的文字；原生写入失败后能在同一选区重试。
- Modules / Interfaces / Seams / Adapters: Svelte 阅读器与 Tauri 剪贴板插件；Android 仅给本地主窗开放纯文本写入，桌面纯文本读写授权保持原样。
- Candidate and tradeoffs: 复用已锁定插件，不开 WebView 剪贴板权限，不另建 Kotlin bridge。沿用 [ADR-0004](../decisions/ADR-0004-modular-monolith-adapters.md) 的显式平台 adapter 与书籍信任边界。
- Evidence / review trigger: 检查锁定版 ACL 和实际配置；验证浏览器交互和 Linux、Android 系统剪贴板。任何超出本地主窗纯文本写入的授权变化须另行审查。

## Acceptance Criteria

- Android 用手柄选择正文后，点击复制，系统剪贴板得到本次选择的纯文本；不裁掉已选的首尾字符。
- 成功才显示「已复制」并清除本次选区；失败不显示成功，保留选区可重试。复制完成时不清除新选区。
- Linux 原生菜单仍可用鼠标复制并在外部编辑器粘贴；桌面输入、浏览器 demo、书籍权限及 Android 原生手柄保持原契约。

## Files And Steps

关联验收：[Issue #1](https://github.com/weichzh/Atha/issues/1)。先确认并复现旧通路，再按需修改 `reader/app` 选区动作和 Tauri clipboard capability。用现有浏览器场景覆盖调用、文本与失败重试，记录真实目标复验步骤。

## Checks

定向浏览器场景、剪贴板权限静态核对、受影响的代码检查与构建、干净候选工作流门。Linux WebKitGTK、Android 系统剪贴板实际操作由父任务验收。

### Linux 与 Android 专项验收

用现有原创 EPUB 生成器准备隔离样本，无需跑整套 Linux 验收：

```bash
mkdir -p artifacts/local/audits/reader-selection-copy
work=$(mktemp -d "$PWD/artifacts/local/audits/reader-selection-copy/native.XXXXXX")
python3 scripts/tests/reader-linux-epub.py "$work/selection.epub"
# 在真实桌面会话中运行；candidate 指向待验的原生可执行文件。
XDG_DATA_HOME="$work/data" "${candidate:?set candidate}" "$work/selection.epub"
```

在该书「原文章节」搜索 `青铜钟下的一只白鹭掠过河湾` 并跳到唯一结果。先在其他编辑器中把一个不同的公开哨兵文本复制到系统剪贴板。

- **Linux WebKitGTK**：真实鼠标拖选该词句（不包含两端标点），在选区内右键并点选区工具条「复制」。应先看到「已复制」，随后在外部编辑器粘贴并逐字比对。不得以 Ctrl+C 代替工具条点击。记录候选、WebKitGTK 版本和 X11 / Wayland。
- **Android**：按[真机流程](../agents/references.md#pct-al10-真机与-adb-取证)打开同一 EPUB。手指长按，拖手柄精确选择同一句，轻点工具条「复制」。确认「已复制」、本次选区结束，随后在另一应用的普通文本输入框用系统菜单粘贴并比对。
- **Android 失败和重试**：在允许调试的测试包上，用该 WebView 的 DevTools 给 Tauri 初始脚本的 `invoke(cmd, payload, options)` 函数首行设条件断点 `cmd === "plugin:clipboard-manager|write_text"`。用同样的手指动作触发复制；暂停后只把本次参数设为 `payload.text = null`，移除断点并继续，让原生 IPC 拒绝非法参数。确认失败提示、手柄与工具条仍在，不重新选文，直接再点「复制」。在外部编辑器粘贴，必须得到原句。要核对失败没有改写剪贴板，另做一次失败对照，只在失败后粘贴并确认还是哨兵。只在隔离 debug 包做故障注入；无需改权限或发布代码。

记录 Android 型号、系统和 WebView 版本、候选 APK、手指操作与结果。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 需扩大权限、操作真实目标或提审时交父任务。

## Approval

用户以「开始设定 goal 实现吧」批准按完整方案逐片实施；本记录仅涵盖第 01 片「修复正文选区复制」。
Android 模拟器断连后，用户另行批准在 PCT-AL10 同签名覆盖试用包，并用公开样本验收。

## Rollback

回退此切片即可撤除 Android 剪贴板授权及本次实现；无数据迁移。

## Result

- Iteration: 1
- Review findings: 基线 Chromium 触屏点击未发送原生 clipboard IPC；旧分支在 Android 请求已被策略禁用的 Clipboard API。状态中的 `.trim()` 不是复制契约。旧代码按 Svelte 状态对象判同一选区，无法识别 IPC 等待期间已改变、尚未等到 RAF 的 native Range。
- Repair: Tauri 复用原生纯文本写入；复制主指针按下阻止选区塌缩，点击读取当前正文 Range。成功只清除原 Range，失败无选区写操作。
- Validation cases: 新专项的第一轮误把常驻 live-region 容器视为 toast，改为断言无成功内容后通过；故障注入与慢写竞态均通过。
- Remaining delta: Linux 系统剪贴板、Android 导入后的实体触摸与系统粘贴、独立审查。
- Evidence level: 本地源码、锁定版权限清单、Android 交叉编译检查和 Chromium。
- Stop reason: 交父任务验证真实目标并发起独立审查。

- Iteration: 2
- Review findings: 独立审查发现跨显式换行时 Range.toString 拼接两行；取消后重选同位置时，旧写入会清除新选区。
- Repair: 复用已验证属于正文的 Selection 读取纯文本；清除前同时核对选区操作世代和实时端点。
- Validation cases: 同一个 Chromium 专项先在第一轮候选上复现两项失败，修后通过；选区单测、Svelte 检查与 Vite 构建通过。
- Remaining delta: Android 原生点击复制并在另一个应用粘贴；模拟故障后的重试已验，Android 原生故障路径未执行。
- Evidence level: 定向 Chromium、Linux WebKitGTK 原生鼠标/系统剪贴板；Android 已构建并安装 x86_64 Debug 候选，未验功能。
- Stop reason: Android 16 模拟器在打开测试书后断连；按 T3 提示重开一次后，设备截图仍失败。恢复稳定 Android 目标后续验，不在设备不可达时重复构建或启动全量。

- Iteration: 3
- Review findings: 复核通过；仅待 Android 系统剪贴板实测。
- Repair: 无代码改动。按批准使用同签名的 arm64 试用包覆盖安装。
- Validation cases: 在 PCT-AL10 长按公开 Markdown 正文选中 `AthaClipboard`，Android 原生手柄可见。点 Atha 的「复制」后显示「已复制」并清除选区；在系统设置的搜索框用系统菜单粘贴，得到逐字相同的文本。
- Remaining delta: 原生 IPC 故障未在真机注入；失败重试、首尾字符和慢写竞态由定向 Chromium 回归覆盖。
- Evidence level: Linux WebKitGTK 和 PCT-AL10 Android 系统应用的剪贴板验证；非人工手指操作。
- Stop reason: 复制专项验证通过，可提审。

## Review

Astra medium 对第一轮候选的两项阻塞已在第 2 轮修正；复核 2ab6d9f9 未发现新的代码阻塞，可以进入目标验收。

## Evidence And Residual Risks

- `mise exec -- node reader/app/tests/android-reader-insets.browser.mjs --selection-copy [预览 URL]`：复用原有 Vite 预览、假 AndroidX 端口、同一正文 fixture 和首屏等待。基线 1.57 秒于无 IPC 调用处失败；候选约 1.5 秒覆盖真实 Chromium 触屏事件、首尾 NBSP、调用成功前无提示、故障重试与后来选区。剪贴板 IPC 在此场景为 mock。
- `mise exec -- node reader/app/tests/reader-chrome.browser.mjs`：Chromium 实际浏览器剪贴板与拒绝后的选区通过（约 10 秒）；`node --test reader/web/selection.test.mjs` 11 项通过。
- Svelte check 与 Vite 生产构建通过；Android arm64 Rust `cargo check --offline --locked -p atha-reader-app --lib --target aarch64-linux-android` 约 27 秒，生成的 Gradle 文件包含锁定版 clipboard 模块。构建生成的 Android ACL 清单与启用列表核对为本地主窗仅 `write_text`，无默认、读取、图片、HTML 或清除权限。
- Linux `cargo test --offline --locked -p atha-reader-app --lib browser_permissions_are_disabled_by_policy` 冷编译约 53 秒，通过 WebView 剪贴板读写禁用断言。
- Android insets 无参场景在书架 `.nav-shell` 安全区断言停止，尚未进入阅读。未调整书架行为；新的复制专项独立于该旧断言。
- 代码候选 2ab6d9f9：隔离 X11 的 Linux WebKitGTK 用鼠标拖选公开样本，经右键打开工具条并点「复制」；另一个 X11 进程从系统剪贴板读到 `AthaClipboard`。收据：`artifacts/local/audits/reader-selection-copy/linux-clipboard-receipt.json`。
- 同一代码候选的 Android arm64 试用包，版本 0.1.1（1001）：在 PCT-AL10 / Android 10 / Huawei WebView 114.0.5.302 同签名覆盖；实际 APK 匹配候选，首次安装时间不变。正文选区、复制成功画面和系统设置粘贴收据均在 `artifacts/local/audits/reader-selection-copy/`。Android 16 模拟器只验证了当时的安装与导入，Windows WebView2 未测。
- 效率复盘：提前启动双平台构建，首轮审查后的代码修正导致重编。后续等独立审查关闭代码阻塞，再编译目标包；真机先比对已安装签名，可省去签名不匹配时的构建。复用现有 APK 构建/安装脚本、WebKitGTK 隔离进程及 Chromium `--selection-copy`，不另写剪贴板 runner；模拟器恢复后留给下一片，不重跑本次系统复制或全量测试。
