# 书架手工分组

## Status

implemented

## Problem

藏书增多时，读者需要把几册书收在一起。首版把分组另列在「全部藏书」上方、又把组内书全铺在下面，归组没有让书架变短。

## Scope

首版只提供扁平手工分组：每书最多一组，独立于标签、主题、系列、收藏；普通导入仍为未分组。不增加嵌套、自动规则、同步或组内导入入口。阅读、最近在读、书源、封面、Message、Locator 和 capture 准入保持原样。

按同一部 PCT-AL10 上实际观察的微信读书书架修订：分组是书架里占一个位置的文件夹，组名和最多四张原比例封面组成预览；不另设分组栏或「未分组」卡。选择书后直接选已有组，或输入名字并一步创建、移入。保留既有分组、备份和恢复；仅在原命令内补足原子的新建并移动操作。无框线选中与点按反馈见[交互反馈](interaction-feedback.md)。

## Architecture Impact

present

- Design purpose: LocalLibrary 持有有界版本化分组投影，成员绑定书架登记代，不绑定 Edition 的全部生命周期。
- Drivers / quality scenarios: 批量移动要么全成要么不变；移出或删除后无成员复活；资料库备份恢复应保留同一事实及失败前状态。
- Modules / Interfaces / Seams / Adapters: LocalLibrary、应用级 .atha-data、同资料库锁与准入的 Tauri 书架 adapter、Svelte 书架。
- Candidate and tradeoffs: 单个原子投影支持跨书变更和独立空组；逐书字段不能用一次原子写发布整批，uiPrefs 也没有可靠的书架生命周期。
- Evidence / ADR / review trigger: 延续 ADR-0010；用公开 Rust 夹具和 Vite / Playwright 专项证明，原生验收另行记录。出现嵌套、同步或新写入者时重新评估。

## Acceptance Criteria

- [x] 无搜索时，主书架只显示未归组书和真实组卡，网格和清单都不重复组内书；两书入同一组后，根视图少一个位。组卡使用现有书架密度及占位，原来存在的空组可进入管理。
- [x] 点击组卡进组只看成员，返回原位置与焦点；全架搜索仍直接命中组内书，组内搜索只匹配本组。保留五项排序语义及当前结果多选，不把组卡当作已选书。
- [x] 选书后列出组目标，点组直接移动；创建并移入只需确认一次。打开选组面板即固定登记批次；任一登记失效后只能取消并重新选择，不留下空组或部分成员。组内可改名、移出及删除分组。
- [x] 删除分组只解组；移出书架或删除本地数据后进程中断或重导同一 Edition 都不能复活成员。
- [x] .atha-data 严格白名单和同源语义验证；旧包恢复为无组，新包兼容结果、损坏拒绝和回滚有记录。
- [x] 后端提交前不写新浏览器状态；Prepared 中断或部分发布恢复后保留旧快照，直到 WebView 应用并确认，才开放书架。

## Files And Steps

耐久投影与归档边界基于 `7f8591eb03686cd5c03026e50616a0d7f0d38a8d`。文件夹体验修订直接基于 `e69e553afc5f77eadbd00dbcecd2c42858fa087a`（已包含原生入口 `7b990452`），替换首版书架投影和选组器，不改变备份 schema。验收背景见 [Issue #2](https://github.com/weichzh/Atha/issues/2)。

## Checks

在工作树根目录，使用锁文件对应的前端依赖：

```sh
python3 scripts/tests/test_tauri_command_permissions.py
cargo test --locked -p atha-backend --test local_data shelf_groups_create_and_move
cargo test --locked -p atha-backend --lib local_data::tests::reopened_prepared_restore
cargo test --locked -p atha-backend --test local_data prepared_recovery_and_committed_rollback
cargo test --locked -p atha-backend --test local_data aborting_a_prepared_restore
(cd reader/app && pnpm run build && pnpm exec svelte-check --tsconfig ./tsconfig.json)
node reader/app/tests/shelf-groups.browser.mjs
node reader/app/tests/local-data-restore.browser.mjs
bash scripts/check-workflow.sh --base 7f8591eb03686cd5c03026e50616a0d7f0d38a8d
```

后续原生验证可复用原创 FB2：`node reader/app/tests/fixtures/shelf-sort.mjs <空目录>` 生成 5 册。Linux 与 PCT 复用同一候选及原创书：根选两册 →「分组到」→ 输入名称并一次确认 → 根书位由二变一 → 进组开书并验证两次返回。Linux 若复跑恢复，使用独立资料库；PCT 只试分组，不恢复真实书库。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 独立审查、Linux WebKitGTK 隔离备份和 PCT 同签名公开样本验收交回父任务。
- Per-iteration receipt: 记录在 Result 与 Evidence And Residual Risks。

## Rollback

撤回候选代码前保留资料库备份；不以降级软件代替已备份分组的恢复。恢复失败沿用已有 rollback。

## Approval

用户在对照本机微信读书后批准改为书架内文件夹，并要求所有选择和点按反馈去掉框线。只提交当前隔离分支；实现阶段不推送、不操作共享 GUI、设备或 APK。

## Result

- Iteration: 实现与本地专项复验。
- Review findings: 初次回滚夹具未确认浏览器回滚、下次恢复返回 `Busy`；生产书架重开此前也会对 `rollback-pending` 调用只接受 prepared 的 abort。窄屏顶部反馈遮挡返回控件，单册批量工具文本相挤。
- Repair: 浏览器应用回滚状态后调用 finish；窄屏反馈挪到底部导航上方，收短工具可见标签且保留可访问名称；无组时把入口放在全部藏书标题一行。
- Validation cases: Rust 3 个公开资料库测试及 1 个发布中断恢复测试通过；Chromium 320×640、390×800、1280×800 验创建、改名、空组、范围／查询变化后选择、换组、移出分组、阅读器往返焦点、删除确认与进度保留。另验分组成员的记忆回跳定位线程、模拟 Tauri 启动确认回滚后打开书架。
- Remaining delta: 独立审查和原生目标验证。
- Evidence level: Linux 本地 Rust 夹具、Vite / Chromium；模拟 Tauri rollback RPC 不算原生。
- Stop reason: 达到子任务的本地交付边界。

### 准入阻塞修订

- Iteration: Astra 首审后的专项 Repair / Validate。
- Review findings: 父候选在 commit 之前写 incoming localStorage；Prepared 启动回滚会立即删除旧快照，允许 A 的目录与 B 的进度混用。
- Repair: 同一资料库锁下，Prepared（包括缺发布 marker 的部分目录交换）转为耐久 rollback-pending；正常流程 commit → 应用已提交 BrowserState → finish。WebView 重载走同一恢复入口；仅 finish 回执失败时保留已匹配的数据，不另行回滚。
- Validation cases: Rust 验 Prepared、带 marker 部分发布、无 marker 部分发布三种断点，用不同组名和进度断言 A 快照、锁、重复打开、目录及源文件；原公开回滚夹具继续验证 Message 和快照资产。Chromium 通过真实设置和书架 adapter 观察实际 localStorage 写入与 IPC 顺序，覆盖成功、commit 失败、写失败、旧 Prepared 重载及 finish 失败后重载。
- Remaining delta: 修订后的独立复核、Linux 隔离库成功／中断实测及 PCT 分组实测。
- Evidence level: Linux Rust／Chromium，本次未编原生包。
- Stop reason: 达到修订的本地交付边界。

### 原生入口修订

- Linux WebKitGTK 与 PCT-AL10 的首次候选打开后均无法加载书架。隔离 WebKitGTK 调用显示 `list_library_shelf not allowed. Command not found`，而旧 `list_library_books` 仍读到公开书。两个新命令已注册却未加入资料库主窗能力表。
- 将两条命令补入既有 `allow-library-commands`，不变更窗口、来源或原生锁。新增注册表／权限表的毫秒级一致性检查：旧候选报告两项缺失，修订后通过。此后先跑该检查再编原生候选。

### 书位与选组修订

- Review findings: 390 px 基底的 5 本公开样书即使已有两本归同组，根仍显示 5 本书、组卡和「未分组」入口。
- Repair: 网格与清单共用书位投影。组卡占首个排序后成员的位置，空组按创建顺序置后；全架搜索返回书而非文件夹。直接点组行提交；命名确认调用一次 `createAndMove`，验证所有登记后才发布。
- Validation cases: Chromium 320、390、1280 px 验根书位、正反排序与清单、空组、搜索与可见选择、单写移动、新建失败/取消/重试、组和阅读返回、四封面比例；Rust 新登记反例断言旧投影字节不变，没有空组或半批。ACL、前端检查/构建及文档门通过。
- Remaining delta: 独立审查发现同一面板会在登记更新后缩小批次，进入下一轮修补。
- Evidence level: 本地 Linux Rust 与 Chromium；截图、基底反例及运行日志见 `artifacts/local/manual-book-groups/folders/`。
- Stop reason: 只验证受改行为；复用已经验过的归档、回滚和原生入口证据，不对两个中间提交分别构建原生包。

### 固定移动批次

- Review findings: 两册中一册登记变更后，首次请求被拒；书架刷新后，同一面板却能提交剩下的一册。
- Repair: 在打开面板时固定完整登记批次；登记失效后锁定所有提交入口，聚焦「取消」，关闭后退出选择。普通写入失败仍可按原批次重试。
- Validation cases: 两册选中、新建或直移前替换一册登记。旧候选在「仍可提交」断言失败；修订后两条路径都不能再提交且零写入，取消后恢复到「选择」按钮。Linux WebKitGTK 在隔离的 360 CSS px 窗口，五册原创 FB2 中两册成组，根只显示三册和一个组位；键盘进组、打开原书、逐级返回后复核原书焦点、原组焦点和组卡纵坐标（192 → 192 px）。
- Validation cases: PCT-AL10 同签名覆盖后，长按选中公开样书、全选两册、点已有组一次即移动；根视图只留组卡，进组可见两册。系统 Back 从阅读回到原书、再从组内回到原组卡，两次焦点均恢复。未对手机资料库做恢复。
- Remaining delta: 真实书库副本的跨平台备份复验留在 Issue #2；本次不在真机还原测试包。
- Evidence level: 定向 Chromium、Linux 原生 WebKitGTK、PCT-AL10 真机自动化操作。
- Stop reason: 复用公开样书、签名安装入口和既有隔离 WebDriver；两端各构建一次。Linux 首轮误把正文宿主挂载当作可交互，复跑改为等待 `data-screen-ready`，未重编候选。保持定向入口，不新增全量脚本。

## Review

Astra 独立复核通过 `b0c79a0` 的恢复事务边界；`7b990452` 在隔离 Linux WebKitGTK 上验证 Prepared 后重启得到 A 组＋offset 7，成功从归档恢复得到 B 组＋offset 29。首版分组形态未通过用户验收；修订为书架内文件夹后，Astra 对 `f9db08bc` 提出的批次缩小问题已由定向红绿用例关闭。

## Evidence And Residual Risks

本地日志和截图位于 `artifacts/local/manual-book-groups/`；最后运行的集成夹具、发布中断测试和浏览器专测分别耗时约 4.4、5.0 和 11.1 秒。已检查初次使用、多选、删除确认和宽屏组内截图。

Rust 夹具覆盖原子批次失败、组和登记持久化、两条删除路径与同 Edition 重导、删除意图落盘后中断、匹配旧登记的升级及制品语义损坏。旧包用 schema 1 白名单和无登记代记录重建；旧代码 `validate_manifest` 只接受 schema 1，因此拒绝新 schema 2 制品（源码判断，未运行旧壳）。新登记会写入旧应用不认识的可选字段；完整数据请用兼容版本恢复，不直接让旧版打开已写入新登记的活动资料库。

修订专项日志在 `artifacts/local/manual-book-groups/restore-repair/`。父候选的 Rust 反例丢失 Prepared 收据，Chromium 反例在 commit 开始前写入了仅属于 prepare 的进度；修订后通过。没有改归档清单、版本或 staging 校验，沿用首轮两版兼容证据。
