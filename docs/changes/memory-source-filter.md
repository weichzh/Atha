# 记忆按原文检索

## Status

accepted

## Problem

记忆搜索会让一段原文随笔记和回复重复出现，也会命中只有笔记提到的词。只想找书里写过什么时，现有三个范围无法把引文单独列出。

## Scope

在现有横排筛选中依次提供「全部／原文／标注／对话」。「原文」取每个可见根 Message 的当前 SourceAnchor，一根一条，只匹配引文，不展示或复制笔记正文。旧三个范围保持各自的结果语义。条目详情、定位、挑书抽屉、页标题与布局分别处理。

## Architecture Impact

present

- Design purpose / quality scenario：多条回复共享一次引用；即使最新 200 条都是回复，仍能找到更早的原文。
- Modules / Interfaces / Seams / Adapters：MessageStore、已有资料库搜索 IPC 和浏览器 demo 接受 `source`，沿用 `ReadingMemoryHit` 的根、Conversation、Edition、Locator 与既有快照查询。原文投影的 `text` 为空。
- Candidate and tradeoffs：复用既有索引，以当前根身份及引文列约束候选，再排序截取；在前端对旧结果去重会丢失被截断的根，也无法排除笔记正文命中。
- Evidence / review trigger：用公开夹具对照未限定列、静默重复、历史 Anchor 和限额。只有事实存储或索引策略改变时才重新评估。

## Acceptance Criteria

- [x] 有笔记或只有标注的可见当前根均出现一次；回复不新增条目，根墓碑、无当前 Anchor 和历史 Anchor 不进入结果。
- [x] 空查询按最近；短词逐字匹配；三字符以上按既有全文相关排序或显式最近。限定列、过滤和排序先于 200 条限额，旧三个范围不回归。
- [x] 320 px 与桌面上四个筛选都可操作；当前项有可访问状态；简约、详细、复制使用引文而不是对应的笔记内容。

## Files And Steps

独立基底 `beb85cc3b06965a0835b3e8dd017aefb70f73130`，对应 [Issue #1](https://github.com/weichzh/Atha/issues/1) 的阅读记忆切片。先用公开 SQLite、生产前端 Chromium 回归暴露旧行为，再实现查询投影、demo 与筛选入口。

## Checks

运行定向 Rust、前端类型与构建、`--memory` 专项和工作流门。Linux WebKitGTK 复用现成 `memory` 场景的隔离书库；父任务执行原生专项与独立审查，PCT-AL10 随组合候选统一试装。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 需要真实目标或审查时交回父任务；本切片不启动共享浏览器会话或设备。

## Rollback

回退切片提交。数据库、索引、快照、权限与配置未迁移。

## Approval

用户已授权独立四项筛选切片。实现子任务仅本地提交，不推送、不提审或试装。

## Result

- 红：在原查询上只接入 `source` 枚举时，多个回复使一个根返回三条，200 条新回复使原文投影返回错误的 200 条；基底前端仍只有三项。
- 绿：Rust 的五个定向用例通过（原生夹具 writer 保持忽略）。空查询、短词（含 `%`、`_`、反斜杠）、限列全文、重选、墓碑、排序和上限均有覆盖；201 个可见根的夹具验证相关与最近确实选出不同的前 200 条。
- Chromium 生产构建的 `--memory` 通过既有记忆回归及新原文路径。已查看 320／1440 CSS px 实图，四个筛选和排序同排、原文未标成纯标注；键盘可切换，实际剪贴板只含书名和引文。浏览器 demo 沿用按更新时间排序；SQLite 的全文 rank 由 Rust 验证。

## Review

待父任务提交实际候选进行独立审查。

## Evidence And Residual Risks

红绿日志、试合输出和截图保存在 `artifacts/local/memory-source-filter/`。复跑入口（仓库根目录）：

```bash
cargo test --offline --locked -p atha-backend --test message_reading reading_memory_
pnpm --dir reader/app check
pnpm --dir reader/app build
node reader/app/tests/reader-app.browser.mjs --memory
```

Linux 原生专项复用同次构建的隔离夹具，不另导书或写用户资料：

```bash
app=$(mise run linux:run -- --build-only)
mise run reader:verify -- memory --application "$app"
```

Linux WebKitGTK 已用产品代码 `4a81b71a` 在 360／1000 CSS px 的隔离窗口复验：空查「原文」从四条消息收敛为两根；`第二节正文` 从「全部」三条收敛为一段，短搜 `正文` 只命中本书当前引文，历史引文 `正文重点` 不命中。`公共记忆` 在「原文」无结果，「全部／对话」各两条。断言已并入现有 `memory` 专项，无需新命令；收据见 `artifacts/local/memory-source-filter/native/memory.json`。PCT-AL10 留待统一试装。
