# 退役全量测试入口，按场景复用 Linux 阅读候选

## Status

accepted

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
- Review findings：M2 Windows 验收仍有无参组合；Linux 词典包装仍隐式调用旧 FB2 GUI、应用构建和手势矩阵。
- Repair：Windows 保留原搜索、内存、强杀恢复和性能断言；样本先选 ID。Linux 词典直接复用候选、预编译 release 测试工具和同一隔离 WebDriver。私有清单、MDict／Kindle／MDD 与预算断言沿用；Svelte 查词卡核对候选的实际释义。移除旧 FB2 的无调用词典分支。
- Validation cases：PowerShell AST、五个单项的路由、无参/错误输入、Linux 转接及失败传播通过；Bash 预检 20 项通过，含私有输出缺失、MDD 缺失、超预算、释义不符和收据隐私反例。工作流门在候选提交后运行。
- Remaining delta：真实 Windows / Linux 私有词典需按平台单独验收。
- Evidence level：本轮 CLI、路由夹具和静态预检。
- Stop reason：本轮不操作 GUI、设备或私有样本。

## Review

本地候选待复审。

## Evidence And Residual Risks

本机输出：`artifacts/local/scoped-reader-checks/`；第 2 轮的 AST、CLI 和 stub 收据在 `round-2/`，未执行真实 Windows 或私有词典 GUI。AppImage 打包隔离、已有包的调用路由和收据拒绝使用模拟制品；实际打包、共享 GNOME 书架和 AppImage 启动由父任务在审查后按范围验收。未运行私有公式样本、完整回跳真壳、Windows WebView2 或 Android 设备。独立内核的运动指标不能用于产品壳卷页或 Android 实体触摸。
