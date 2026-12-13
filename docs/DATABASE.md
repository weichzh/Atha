# 消息数据库

[MessageStore](../backend/atha-backend/src/messages/store.rs) 管理 `Messages/Messages.sqlite3` 和相邻的 `Assets/`。数据库保存关系和历史，资源按 SHA-256 寻址。消息与引文的含义见[消息与引用](MESSAGE-READING.md)。

## 迁移与回退

使用锁定版本的 `rusqlite` 和随包 SQLite，使各平台具备一致的 FTS5 与在线备份能力。每个连接启用外键和 WAL。升级依赖时复核实际 SQLite 版本、编译选项、完整性和迁移测试。

打开数据库时按 `PRAGMA user_version` 逐级执行[版本化迁移](../backend/atha-backend/src/messages/schema.rs)，当前为 v2。迁移在 `IMMEDIATE` 事务内完成，成功后更新版本，失败时回滚。拒绝打开未来版本。回退程序时恢复升级前的兼容备份，避免旧程序误读新增字段。

## 写入与进程中断

- 修订、关系、删除标记、搜索投影和 Outbox 事件随业务写入一起提交。编辑需匹配当前修订 ID，冲突时保留已有版本。旧标注与迁移凭据一起写入，重复导入不会新增副本。
- 创建或重选引文时，先取得 SQLite 写锁，将资源写入独占临时文件，同步后重命名为最终哈希名。Unix 上还要同步目录，再提交数据库引用。若进程在两步之间退出，数据库不会指向半写入的资源。
- 打开时拒绝资源目录重定向，清理只限于应用临时文件和未被引用的规范哈希文件或符号链接。保留未知文件、目录及已引用的损坏资源。读取、导出和复用都核验普通文件类型、长度与哈希；损坏时返回 `corrupt-message-data`，完整性检查失败。
- `Assets/.atha-maintenance.lock` 协调跨进程维护。备份持共享锁，启动清理和恢复持排他锁，防止一方删除另一方正在使用的资源。普通消息写入由 SQLite 事务协调。

## 检索与定位

[检索](../backend/atha-backend/src/messages/query.rs)只返回当前修订，排除消息或根消息已删除的记录。三个及以上字符使用 FTS5 短语匹配，短词使用转义的 LIKE。按版本、范围和回顾条件过滤后再分页，每页最多 200 条。

- 跨书查询通过完整版本 ID 限定书籍。只查原文时，每个根引文只出现一次，使用根消息身份读取快照。
- 书内查询启用 `matchTargets` 后，正文和引文分别命中。跳转前重读对话，核对当前修订或锚点，避免编辑后沿用过期结果。
- `message_roots` 省略偏移量时最多返回 1,000 条摘要。全书定位用 `message_root_index`，按章读取引文，避免漏掉早期标注。

## 消息备份

[备份与恢复](../backend/atha-backend/src/messages/backup.rs)使用 SQLite Online Backup API 获取活动库的一致快照。schema 1 的 `.atha-backup` 只包含 `manifest.json`、`Messages.sqlite3` 及其引用的 `assets/<sha256>`。清单与单个资产各限 16 MiB，最多 65,536 个资产，总展开量不超过 8 GiB。

临时包写完后同步并重新打开校验。桌面端以硬链接发布，防止覆盖已有文件。Android 只在[独占缓存目录](PLATFORM.md#android-文件与存储)内使用同目录重命名，再交给系统文件选择器。

恢复前核验条目集合、容量、长度、哈希、数据库结构签名、完整性和外键，还要核对修订、引用、快照、迁移凭据、Outbox、搜索投影和全部资源。先发布资源，再用在线备份接口替换数据库。未完成的数据库写入由 SQLite 回滚，未引用资源可在重开时清理。[整库恢复](DATA-RECOVERY.md)复用同一校验与替换过程。

验证入口：[消息集成测试](../backend/atha-backend/tests/message_reading.rs)、[持久化测试](../backend/atha-backend/src/messages/durability_tests.rs)。
