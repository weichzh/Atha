# 退役全量测试入口，按场景复用 Linux 阅读候选

## Status

implemented

## Problem

默认本地测试叠加 Node、Rust workspace、构建及 Linux GUI；验包和公式压力样本又隐式执行无关的原生场景。低成本的提审检查、试用构建与真实验收应各有入口。

## Scope

只改测试编排、Mise、验证夹具和文档。撤下默认全量入口，保留独立断言、工作树及 PR 共同祖先门、真实 AppImage 文件关联、公式性能和隐私、原生书架返回、卷页与精确回跳等专项。Android 试装、仓库清理、阅读产品、数据库和权限不变；不加云 CI。

## Architecture Impact

none

## Acceptance Criteria

- 没有一键全跑；无参、未知场景或缺候选，在构建、写入试验资料和启动 GUI 之前失败。
- Linux 构建能保留可直接运行的候选，并备好复验需要的原生夹具工具。验收不编译；一次只执行一个显式场景。
- AppImage 验证只检查包与文件关联、普通启动和日志隐私；独立打包不覆盖旧包。公式只验压力样本、相关分页和运动，私有标识不出现在收据。
- 保留正反例：差异门、原生动作超时的专属进程清理、精确可视原文与同章错页、剪贴板隔离和失败退出。

## Files And Steps

退役 Bash / Node 全量组合。复用 Linux 启动器、现有公开夹具生成器和收据，将 Linux 构建、GUI 场景与本地代码范围分开。AppImage 分离打包和复验。同步当前工作流、README 和代码地图，历史结果仍归属当时的候选。

## Checks

只跑语法、选定 CLI 与隔离夹具、真实 Git 差异门。独立审查通过后，父任务在指定共享平台选代表场景；本切片不操作共享 GUI 或设备。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 需要共享桌面、设备、外部写入或扩大产品范围时停下。

## Rollback

回退该工作流候选即可恢复原脚本。产品数据、安装和版本无需迁移。

## Approval

用户批准「全量测试不要做，可以删除了……针对性做专门的测试。对于复用性高的命令乃至命令组，做成脚本调用」。以本机获批界面方案第 8 节与专项交接清单为实施范围。

## Result

- 删除 Bash 快速全量、Node 自动发现与旧公式全量包装。Windows 格式和旧 host 脚本仅执行各自 Rust 目标。提审与工作树继续使用同一文档门。
- `linux:run --build-only` 保留应用、三个原有夹具生成器及同源诊断内核；`reader:verify` 消费该候选，一次只执行一个场景。AppImage 打包、复验及私有公式均为显式路径。
- 在 Linux 从本工作树仅构建 debug 候选，耗时 100.5 秒。隔离 Xvfb 的 WebKitGTK 真实选区复制用同一候选完成，外部读回原文且 AppLog 隐私检查通过，耗时 8.2 秒。交互专项 65 项单测和 Svelte 类型检查通过，耗时 4.3 秒。

### 第 2 轮

- Iteration：2。
- Review findings：M2 Windows 验收仍有无参组合；Linux 词典包装仍隐式调用旧 FB2 GUI、应用构建和手势矩阵；验包能接受错误的桌面程序名和来自另一 AppRun 的收据。
- Repair：Windows 保留原搜索、内存、强杀恢复和性能断言；样本先选 ID。Linux 词典直接复用候选、预编译 release 测试工具和同一隔离 WebDriver。私有清单、MDict／Kindle／MDD 与预算断言沿用；Svelte 查词卡核对候选的实际释义。移除旧 FB2 的无调用词典分支。AppImage 检查桌面入口实际对应包内应用、收据来自本次解包的 AppRun。
- Validation cases：PowerShell AST、五个单项的路由、无参/错误输入、Linux 转接及失败传播通过；Bash 预检 20 项通过，含私有输出缺失、MDD 缺失、超预算、释义不符和收据隐私反例。工作流门在候选提交后运行。
- Remaining delta：真实 Windows / Linux 私有词典需按平台单独验收。
- Evidence level：本轮 CLI、路由夹具和静态预检。
- Stop reason：本轮不操作 GUI、设备或私有样本。

### 第 3 轮

- Iteration：3。
- Review findings：单样本路由已隔离，但子脚本仍先跑全仓 Rust 格式、通用自检与无关单测；上轮 stub 正好截在这层之前。
- Repair：只构建样本需要的旧 host，按选中的 EPUB 导出和运行原有明暗与阅读断言。导出器自检用 `python3 scripts/export_reader_sample.py --self-check` 单独运行；其他代码检查按改动选目标。
- Validation cases：新夹具执行实际子脚本；旧版在启动导出前进入与样本无关的模块扫描，修后只发出 host 构建与该 EPUB 导出两个命令。PowerShell 路由、错参和转接检查约 4.6 秒。
- Remaining delta：Windows WebView2 不在本机；命令轨迹证明单样本不再运行无关检查，产品原有样本断言保留。
- Evidence level：Windows 命令轨迹来自 PowerShell 夹具，不替代原生目标；Linux 候选见下方实际运行收据。
- Stop reason：无关检查已经从单样本路径移除，不重跑未受影响的测试。

## Review

Astra 两次独立审查：确认 AppImage 的两条拒绝和 Linux 词典路由已修正；第二轮发现的单样本隐式组合由执行实际子脚本的命令轨迹覆盖。

## Evidence And Residual Risks

本机输出：`artifacts/local/scoped-reader-checks/`。第 2 轮 AST、CLI 和 stub 收据在 `round-2/`；第 3 轮实际子脚本命令轨迹在 `windows-sample-*.log`。

- 同一 Linux release 候选（代码与 Linux 路由基于 `c9c2caa5`）：`linux:run --build-only --release` 一次构建约 111 秒；用该应用隔离打包 AppImage 约 49 秒，旧包保护另有定向夹具。GNOME Wayland / WebKitGTK 上，解包 AppRun 实测冷启动多文件导入、接续文件启动、普通启动和 AppLog 隐私，6.2 秒。收据：`target/appimage-association.json`。
- 词典复用同一 release，不重编应用，仅补词典测试 fixture 可执行文件。GNOME 远程显示断开时，脚本以不可见视口停止。改用隔离 Xvfb / WebKitGTK 后，实际 MDict／Kindle／MDD、私有清单、预算、原生选词释义与关闭、AppLog 隐私通过，8.9 秒。收据：`target/dictionary-x11.json`，仅含状态与汇总数值。
- Android 试装脚本未改；复用已在 PCT-AL10 验过复制的 arm64 试用包验证原有校验入口，不重复安装。Windows WebView2、私有公式样本和其他原生场景未跑；独立内核的运动指标不能用于产品壳卷页或 Android 实体触摸。
- 效率复盘：按平台共享一个候选，打包与验收分开；一个候选上复用已准备的样本工具。需要词典时在首次构建加 `--dictionary-fixtures`，避免临时补编；远程桌面无显示器时避免原样重试，使用隔离 X11 或等显示恢复。

### 与已验收界面合入

- 合并时保留书架双向收藏排序、选择栏和搜索回焦断言；资料库专项按当前可访问名称验证「分组到」和单册操作。保留源文回跳的精确高亮检查与空「记忆」页断言，没有接回旧的一键全量路径。
- 复用 `9e988b09` 的 Linux 应用候选，只补编绑定本工作树的公开夹具工具。隔离 X11／WebKitGTK 的 `shelf`、`library`、`source-return` 三个专项及 AppLog 隐私检查通过。原生检查首次抓到单册按钮清单仍是旧界面；修正断言和编辑入口后只重跑 `library`，没有重编应用或操作手机。
- Bash 预检、隔离 AppImage 夹具、PowerShell 路由和 Git 差异门复验通过。收据在 `artifacts/local/merge-accepted-ui/`；Windows 原生与私有公式不在本次复验范围。
