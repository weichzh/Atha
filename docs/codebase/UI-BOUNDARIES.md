# 阅读资产与应用接入边界

产品任务和复验场景见[产品上下文](../../CONTEXT.md)。应用前端已移除。以下记录现有存储、内核与宿主之间的约定。

## 资产和恢复范围

| 事实来源         | 需要保全的内容和身份                                                                                                                                                                                                                         | 复核入口                                                                                                                                                                                                                                                            |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 书源和书架       | `SourceBooks/` 保存应用内书源，包括移出书架后留下的源。`Library/` 保存登记和自定义封面，`ShelfGroups.v1` 的成员绑定书籍 ID 和本次登记的 `registration`。`BookOrganization/` 保存收藏、标签、主题和系列，用户显式清空与沿用书源分类含义不同。 | [LocalLibrary](../../backend/atha-backend/src/reader/library.rs) 的 `write_backup_state`、`remove`、`prepare_local_data_deletion`，[分组](../../backend/atha-backend/src/reader/library_groups.rs)和[分类](../../backend/atha-backend/src/reader/classification.rs) |
| 词典和缓存       | `Dictionaries/` 中的词典登记、源、资源及配套索引随库备份。`ImportedBooks/`、文件选择器缓存和日志不入包。旧缓存可能是某本书仅存的可读副本。先核对书源能否重建，缺源时保留缓存并补入同一版本。                                                 | [LocalDictionaries](../../backend/atha-backend/src/reader/dictionary.rs)、[旧缓存与分类测试](../../backend/atha-backend/tests/library_organization.rs)                                                                                                              |
| 消息及引用       | `Messages/Messages.sqlite3` 与 `Messages/Assets` 共同保存作品与版本、对话、根消息、回复与引用、修订、删除标记、历次锚点和快照资源。保留迁移凭据和事务事件。通过 MessageStore 一致备份，避免只复制主库而遗漏 WAL 或资源。                     | [数据库](DATABASE.md)、[消息备份](../decisions/ADR-0006-message-store-backup-restore.md)、[消息读写测试](../../backend/atha-backend/tests/message_reading.rs)                                                                                                       |
| WebView 持久记录 | `BrowserState.json` 只收录全局阅读设置、单书设置与样式模块、书签、进度、最近阅读与完读记录、统计、词典偏好和遗留标注。部分键只用版本 ID 的前 16 个字符，关联进度和引文要核对完整 `contentVersion`。保留应用数据根和 WebView 的源（origin）。 | [library.ts](../../reader/app/src/library.ts) 的 `productionStorageKind`、`captureLocalDataState`、`withoutBookLocalState`，对照 [LocalData](../../backend/atha-backend/src/local_data.rs) 的 `BrowserState::validate`                                              |
| 备份外的状态     | `atha.draft.v1.*` 是本机持久草稿，含正文、选区快照、回复目标和引用。资料库替换和单书清理均会留下它们。应用外观、`atha.ui.prefs.v1` 和上次备份时间也在包外。书架查询、返回位置及焦点属于会话，不能据此推断阅读进度。                          | [草稿键和读取](../../reader/app/src/lib/data/note-drafts.ts)、[书架会话](../../reader/app/src/shelf-session.ts)、[进度投影](../../reader/app/src/shelf-reading.ts)                                                                                                  |

**删除的实际范围。** 移出书架同时移除登记、整理信息和自定义封面，旧分组成员失效。重导同一内容能重新关联保留的进度和消息，不能沿用旧登记的分组。删除本地数据还清除该书源、导入缓存、单书设置、书签、进度、阅读事实、遗留标注和按书统计，保留全局按日统计及消息库。删组只解除归属。以 [书架与恢复测试](../../backend/atha-backend/tests/local_data.rs) 为准，[早期生命周期决策](../decisions/ADR-0010-local-data-lifecycle.md) 记录资料库各部分的恢复条件。

**恢复的实际范围。** `.atha-data` 整库替换，当前写 schema 2，读 schema 1 时无手工分组。内含的 `.atha-backup` 只能替换消息库和引用资产。单书或对话的 Markdown 用于阅读，ZIP 用于交换，均无整库恢复语义。

**兼容方向。** 当前 `StoredBook` 可读缺少 `registration` 的旧登记，按 `legacy:<importedAt>` 识别。合成 EPUB 已验证新旧登记都能编辑分类、重开、移出和重导。反向读取有限制。[既有测试](../../backend/atha-backend/tests/library_organization.rs) 的 `legacy_records_are_editable_and_removal_does_not_inherit_user_classification` 用严格的 `LegacyStoredBook` 读取新登记，在第 257 行因未知字段 `registration` 失败。回退旧程序前要另核活动书库与备份格式兼容性。

## 接入顺序

1. **恢复和启动。** [启动与维护](../../reader/app/src/lib/data/library-maintenance.ts)先恢复未完成的整库替换，再继续单书删除，完成后读取书架并获取启动导入。保留宿主的 `.atha-data-restore*` 和 `.atha-delete-*` 恢复记录。[整库恢复](../../reader/app/src/lib/data/library-adapter.ts)先预检、确认，再提交并写回浏览器状态。写回失败需回滚，确认响应丢失时重开检查待办。
2. **导入和整理。** [书架接口](../../reader/app/src/library.ts)按文件返回结果。分组整批校验登记；收藏可能只完成前几本。删书前核对范围和登记，逐本记录意图、清理浏览器状态、确认完成。备份缺源时可查询书目。
3. **开书和返回。** [开书](../../reader/app/src/lib/data/reader-launch.ts)与[返回](../../reader/app/src/route.ts)绑定书根和版本。同文档开书取消后忽略迟到结果。桌面端已登记的请求必须完成导航，宿主依赖就绪或失败通知完成[文件交接](../../reader/app/src-tauri/src/desktop_open.rs)。返回时刷新内容并恢复来源。
4. **阅读。** [阅读会话](../../reader/app/src/lib/engine/reader-engine.svelte.ts)需要可测量的视口、正文宿主和独立的事件绑定区，见[内核集成测试](../../reader/app/tests/kernel.browser.mjs)。挂载前提供可用区域；恢复 Locator 后再写进度；离开前暂停计时并销毁会话。窗口、资源和排版变化时重新定位。[Android 系统栏](../../reader/app/src/lib/data/system-bars.ts)传递剩余区域，避免重复扣除输入法高度。保留[设置和样式包校验](../../reader/app/src/lib/engine/preferences.ts)及[离线词典](../../reader/app/src/dictionary.ts)的释义过滤。
5. **选段和写入。** 同时捕获版本、章内 UTF-16 范围、原文和快照。全书定位用 `rootIndex`，按章核对原文。[快照呈现](../../reader/app/src/lib/data/snapshot.ts)只读取登记资源，离开时中止并释放临时 URL。草稿键按版本、选区 Locator、回复根消息或编辑修订区分。[写入](../../reader/app/src/lib/data/note-submission.ts)成功后只清除发出的草稿；刷新失败时只重读。遗留标注通过 [migrateLegacy](../../reader/web/message-store.mjs) 幂等导入。
6. **检索和导出。** 跨书查询包括离架记录。书内结果用 [matchesTarget](../../reader/app/src/messages.ts) 核对引文版本或正文修订，旧请求不得替换新结果。恢复删除时先恢复根，再处理单独删除的回复。[导出](../../reader/app/src/lib/data/notes-markdown.ts)限定版本及已保存的目标，保留出处和 `atha://message/<版本>/<消息>` 链接。

## 共用依赖与验证范围

- **访问边界。** 维护与跨书只读查询检查 `message_maintenance.rs` 的 `require_library_window`，书内消息读写检查 `message_commands.rs` 的 `require_reader_window`。改变路由时一起核对 [Tauri 安全配置](../../reader/app/src-tauri/tauri.conf.json)、[命令权限](../../reader/app/src-tauri/permissions/reader.toml)、[平台能力](../../reader/app/src-tauri/capabilities/) 和 [书根与封面协议](../../reader/app/src-tauri/src/protocol.rs)。书籍、快照、词典释义、用户样式及导出文本各自保留校验，诊断只记录受限事件。
- **构建。** [Windows 独立验证宿主](../../reader/atha-reader-host/src/windows/protocol.rs)直接编入共享脚本和正文样式。修改共享接口时同时核对两个入口。浏览器样本只验证内核和 Web Storage，原生存取由 Rust 及目标平台验证。
- **尚待验证。** 书内引文走 `jumpToLocator → goTo`，跨书初始回跳走 `jumpToInitialSource → goToSource`。后者会核对可见原文，前者可能回落到章首，见[导航实现](../../reader/web/navigation.mjs)。还需在原生应用中核对恢复时 WebView 写入失败后的回滚、重启后残留草稿的归属及 Android 文件写入中断。Windows、Android 和真实书库覆盖见[待验收事项](../ACTIVE.md)。按[开发与验收](../agents/workflow.md)选择专项，升级前核对版本、签名与在用功能。
