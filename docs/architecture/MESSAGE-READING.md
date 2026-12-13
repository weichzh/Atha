# 消息与引用

## 引用存档

每个原文引用同时有两个职责：

1. 导航：记录书内位置，便于跳回相关上下文；
2. 存档：记录选中内容的 HTML、当时生效的 CSS 以及呈现所需的资源版本。

存档是历史消息展示的权威来源。原书重导、原文改动或用户样式变更后，旧消息仍展示当时的引用；导航位置仅用于回到当前书籍上下文。

`SourceAnchor` 与 `SourceSnapshot` 是不同事实。Anchor 保存不可变的原始 Locator、原文、上下文和内容哈希，并可另存经过唯一重锚后的当前 Locator；Snapshot 保存已校验的选区 HTML、创建时实际启用的 reader/book/user CSS、呈现参数和选区所需本地资源。自动重锚不能改写 Snapshot；用户主动重选原文则生成新的 Anchor 与 Snapshot 版本。

## 消息事实

- `Conversation` 属于一个具体 Edition，并由引用原文的根 Message 开始；
- `Message` 是唯一稳定用户事实；只含原文引用时投影为标注，含用户正文时投影为笔记或对话消息，不再维护独立 Annotation 事实；
- 每个 Message 都有不可变 `MessageRevision`：source-only 修订表示纯标注，text 修订保存笔记或回复；文字修订可携带经过 allowlist 校验的 Tiptap JSON，`plain_text` 是由同一正文得到的搜索与兼容投影；添加笔记和编辑只追加修订并切换当前修订；
- 根 Message 拥有 `SourceAnchor` 与 `SourceSnapshot`；主动重选原文会创建新的 Anchor 与 Snapshot 版本并保留旧版本，自动唯一重锚只更新当前导航 Locator；
- 回复至多指向一个父消息；一条消息可以另外引用多条既有消息；关系必须同时支持正向和反向查询；
- 删除是墓碑，不物理删除修订、引用、关系或历史快照；默认阅读视图不显示已删除正文；

正文限于受支持的段落、标题、列表、引用、换行、粗斜体和安全链接。Markdown 是交换表示，持久化以受限 JSON 与纯文本投影为准。草稿按版本与写作对象区分，提交成功只清除该次提交的内容。提交成功后若刷新失败，应重新读取，避免重复写入。

## 查询与恢复

- [MessageStore](../codebase/DATABASE.md) 用 SQLite 保存消息及关系。遗留标注通过迁移凭据原子、幂等导入。搜索和高亮都是投影，不另存一份消息。
- 按 Edition 限定书籍，跨书查询包含已离架版本。原文按当前根 Anchor 去重，回复可单独命中正文。查询先过滤再分页。全书定位使用完整位置索引和对应章节的引文，不能截取第一页摘要代替。
- [原文回跳](READER-CORE.md#locator-与导航)核对目标消息、修订或 Anchor 和实际可见正文。回放快照时只用存档的样式、呈现参数和登记资源，拒绝活动内容、外部 URL 和未登记资源。
- 恢复删除时核对版本、当前修订及删除时间，先恢复根，再处理单独删除的回复。可见性、搜索索引和未投递删除事件在同一事务中更新。

## 导出与备份

- Markdown 保留书名、作者、章节、引文、消息、时间和回复关系。书籍内容按字面转义。消息链接格式为 `atha://message/<64 位十六进制版本 ID>/<32 位十六进制消息 ID>`，按两项身份精确解析。
- 按 Edition 或单 Conversation 导出的 `.zip` 是自包含交换制品，只覆盖所选业务范围，不包含完整数据库状态，也没有恢复语义；
- `.atha-backup` 是 schema 1 的完整 MessageStore 恢复制品，只包含 Online Backup API 生成的一致 `Messages.sqlite3`、严格 manifest 和该快照引用的全部且仅有内容寻址资产；
- 恢复是全量替换，不做 merge。backend 在正式写入前校验 entry 集合与容量、哈希、当前 database schema 精确签名、SQLite / 外键完整性、消息关系、Edition / 修订 / Locator / Snapshot 内容、Outbox、旧迁移凭据、FTS NULL-safe 精确投影和资产引用集合；未完成的数据库 copy 由 SQLite 回滚，完成后立即清理新数据库未引用的旧资产；
- `MessageStore::validate_backup` 让应用级恢复在触碰正式消息事实前复用同一完整校验；schema 2 `.atha-data` 把一份 `.atha-backup` 作为唯一消息成员，与书架、耐久书源、词典和浏览器状态一起协调发布；
- 两种备份均未加密，恢复会整套替换。具体范围和中断处理见[消息备份](../decisions/ADR-0006-message-store-backup-restore.md)和[资料库恢复](../decisions/ADR-0010-local-data-lifecycle.md)。
