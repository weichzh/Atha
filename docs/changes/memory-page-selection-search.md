# 记忆页：检索、回看与复制

## Status

implemented

## Problem

跨书记忆的入口、搜索和书架不在同一套工具布局里；浏览列表只能读完整内容，也不能按标注／对话缩小结果或复制所选片段。

## Scope

主导航和页面统一为「记忆」，移除介绍文字。沿用书架的标题、搜索和图标槽及窄屏搜索交互。提供全部／标注／对话、相关／最近、简约／详细，以及只读的可见结果批量复制。保留最近阅读、原文回跳、未在书架的书籍的历史快照和返回后刷新。不改书架、全局输入、消息写入、剪贴板权限、Locator 和快照格式；不做分组、删除和笔记对话窗口调整。

## Architecture Impact

present

- Design purpose / quality scenario：即使最近 200 条都来自对话，切到标注也能找到更早的有效标注。
- Modules / Interfaces / Seams / Adapters：复用 MessageStore 的跨书搜索和同一资料库 IPC，追加可选筛选、排序参数。过滤和排序先于 LIMIT；旧调用保留当前行为。
- Candidate and tradeoffs：拒绝仅重排已截断的客户端结果；在查询中投影当前修订类型。标注是当前仍为 source-only 的根消息；对话是有正文的笔记与回复。不以文案判断类型，也不把根标注及它的回复合并为一项。
- Evidence / review trigger：公开 Rust 夹具验证旧规则、分类边界、最近排序以及墓碑／根 Anchor 约束；客户端走实际控件与既有复制桥。筛选和排序参数不进入存储。

## Acceptance Criteria

- [x] 320–390 CSS px 与宽屏对齐书架头部；搜索无外框，Android mock IME 不被浮动导航遮挡，视图图标表示当前密度且按钮名称说明切换动作。
- [x] 空查询和短词按最近；FTS 搜索默认相关，仍可改为最近；过滤覆盖完整候选集。简约展示书名、时间与短句，详细展示原文、笔记或回复。
- [x] 按 Message 身份逐项／全选当前结果并复制纯文本。过滤隐藏的项不会被复制或重新选中；复制失败保留选择并可重试。
- [x] 搜索去抖、清空、错误与恢复有效；保留近期书、回跳／快照、回到记忆后的原查询刷新；迟到快照不覆盖当前条目。
- [x] Linux WebKitGTK 与 PCT-AL10 同一候选的公开试读。

## Files And Steps

本切片依赖通过本地验收的 `287091fc3c9512fc99ce9d17071cc15f6be51b9f`；实际父提交由 T3 隔离工作树确认。先补 Rust 查询覆盖，再实现查询 seam、记忆界面和定向浏览器专项。

## Checks

Rust 公开消息夹具、Svelte 检查与构建、复用生产 Vite／Playwright 的记忆专项、实际截图和候选文档门。独立审查后再由父任务分别构建一次 Linux 与 Android 候选，复验公开试读。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 独立审查及 Linux WebKitGTK、PCT-AL10 的公开样本路径通过后结束。

## Rollback

回退本切片提交。没有数据库迁移、书库或应用偏好变更。

## Approval

用户批准独立记忆页切片。实现子任务提交到隔离工作树，不推送、不占共享桌面、不编原生 APK 或操作设备。

## Result

- **基线：** 同一 worktree 的实际父 SHA 为 `287091fc3c9512fc99ce9d17071cc15f6be51b9f`。基线渲染的搜索在 360 CSS px 为 y=133、高 46；1440 CSS px 的标题 x=428，与书架 x=248 不对齐。
- **修复：** 默认详细，简约显示围绕命中的短句，两个视图均保留原文与历史快照入口。筛选匹配截取前的全集；选择以命中消息为单位，最后只写纯文本，格式为「书名、原文、正文」，每条之间留一空行。最近翻阅可打开原书；快照连开时旧响应被丢弃。
- **结果：** 320、360、390、1440 CSS px 上，标题、44 px 搜索输入和右侧选择按钮均与书架几何对齐。单独验证了短词、FTS、捆绑 IPC 参数、搜索乱序、实际浏览器剪贴板、Android 写入 mock 与失败重试、切换两本书的快照和可见正文回跳。实际截图复核后限制了宽屏文本行长、使历史快照表面不透底。
- **Linux WebKitGTK：** `2deb366e` 在 360 × 760 与 1280 × 800 CSS px 实测。窄屏页头与书架各测量点相差不超过 1 px；简约实际显示短句，系统 X11 剪贴板只含所选公开笔记。缺书快照渲染了正确原文；有书结果跨文档回到原书与根引用，再返回保留原查询和两条结果。
- **PCT-AL10：** 相同源码的 arm64 包同签名覆盖，保留安装身份与数据。系统输入法打开时底栏避让，首次系统返回收键盘且保留查询。公开标注在「对话」中为空、在「标注」中可选，在系统设置搜索成功粘贴书名和原文（单行输入将换行显示为空格）；从记忆跳回看到了对应原文与标注，再回记忆保留查询。

## Review

Astra 独立审查 `e9934485`：查询分支、结果选择、快照并发和权限合同可进入双端专项；定向指出剪贴板慢写结束时会给新筛选显示旧提示。

父任务将反馈与发起写入的选择及查询世代绑定。定向回归在旧构建上复现切到「标注」后仍显示「已复制 2 条」，在 `2deb366e` 上已通过；写入内容仍取点击时所选条目。

## Evidence And Residual Risks

本机收据保存在 `artifacts/local/memory-page-selection-search/`。冷缓存 Linux `cargo check --offline --locked -p atha-reader-app` 最耗时（约 38 秒，只做类型检查）；Rust 消息专项含冷编译约 15 秒。Svelte 检查约 5 秒、Vite 构建约 4 秒，Playwright 专项约 7 秒。未编原生 APK、未启动共享桌面或设备，未跑全量。

复用命令（仓库根目录）：

```bash
cargo test --offline --locked -p atha-backend --test message_reading reading_memory_
pnpm --dir reader/app check
pnpm --dir reader/app build
node reader/app/tests/reader-app.browser.mjs --memory
```

### 原生验收复用

- **Linux／WebKitGTK：** 复用 [check-tauri-hot-open.py 的隔离 X11／XDG profile](../../scripts/check-tauri-hot-open.py)、360 × 760 与 1280 × 800 的启动预设，以及 `writes_fb2_gate_fixture`／`seeds_reading_memory_gui_fixture`，不用另建书库夹具。第一次探针误查空快照的占位节点，之后改查实际绘制的快照 Shadow DOM。使用相同二进制，最终专项约 7 秒。
- **PCT-AL10：** 复用[同签名覆盖流程](../agents/references.md#pct-al10-真机与-adb-取证)及前一轮已经保存的公开标注，不重复导入或改写书库。回跳返回后观察命令报 `Android snapshot helper output could not be parsed`；查诊断后重新观察，未重放系统返回。

本轮等待审查及反馈修复通过后才各构建一次原生候选：Linux 约 20 秒、Android APK 约 104 秒；没有全量、模拟器或重复试装。原生收据在父工作树的同名证据目录。
