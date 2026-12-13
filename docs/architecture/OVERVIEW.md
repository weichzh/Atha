# Atha 架构总览

当前可用部分为阅读内核及其后端依赖。应用前端不可用。[独立 Windows 宿主](../decisions/ADR-0003-webview2-reader-host.md)用于 WebView2 专项验证。

## 内容处理

1. [Rust 后端](../../backend/atha-backend/src/reader/)校验文件格式、解压预算、路径和内容身份，在暂存区生成书根。相同格式域的同一内容跨路径复用版本；书名不能用于关联进度或消息。
2. 宿主只向可信阅读上下文提供当前书根中的已声明资源。文件选择、窗口身份、命令权限和协议检查见[平台边界](../agents/references.md)。
3. [阅读内核](READER-CORE.md)按 manifest 顺序读取章节，校验并隔离正文，交给平台 WebView 排版。会话负责取消、重排、定位和释放。书籍内容不能调用宿主命令。
4. 选区同时产生定位依据和存档内容。[消息服务](MESSAGE-READING.md)校验版本、原文、快照和资源，以 SQLite 事务记录修订与关系。

## 数据与恢复

- 书架登记、书源和导入缓存分别管理。移出书架会清除整理信息、自定义封面和分组归属，保留书源和阅读状态。删除本地书籍数据还清除该书源、缓存和单书阅读状态。两种操作均保留消息、修订和快照。
- [消息备份](../decisions/ADR-0006-message-store-backup-restore.md)覆盖 SQLite 一致快照和引用资产。[整库备份](../decisions/ADR-0010-local-data-lifecycle.md)另含书架、书源、词典及允许备份的浏览器状态。未发送草稿仅在本机，整库恢复后需核对版本和写作对象。
- 存储恢复跨越文件系统、SQLite 与 WebView。启动先处理未完成的恢复和删书事务，再开放普通资料库操作。避免单独复制活动数据库、覆盖旧草稿或删除缺少耐久书源的缓存。

具体实现见[代码地图](../codebase/MAP.md)，模块与权限划分见[适配器决策](../decisions/ADR-0004-modular-monolith-adapters.md)。
