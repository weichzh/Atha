# 大书库按需检索与本地数据恢复

## Status

implemented

## Problem

打开一本书会读入所有对话；列表与搜索有截断。收藏批量更新重复加载；删除后找回与恢复确认信息不足。

## Scope

本地大规模数据下分页检索、按需加载对话、批量收藏、备份反馈及恢复预检、笔记回收站。用公开样书与隔离合成数据测量，私人书库和设备独立验收。

## Architecture Impact

present

- Design purpose: 大书库按需检索与本地数据恢复。
- Drivers / quality scenarios: 超过上限的笔记和检索命中均可浏览，旧标注可定位；批量收藏仅刷新一次，可恢复部分失败；备份列出缺源并记录成功，确认恢复前展示内容与空间，取消保留原数据；找回已删除的对话和回复并重建搜索。
- Modules / Interfaces / Seams / Adapters: SQLite 消息读写、LocalLibrary、LocalData、Tauri IPC、阅读笔记、记忆和设置。
- Candidate and tradeoffs: 复用现有存储、平台桥和阅读工作区，保持同一份书籍与消息身份；相较新建独立资料库可减少数据迁移与重复维护。
- Evidence / ADR / review trigger: Rust 真实资料库集成、规模基准、Svelte 与 Linux Tauri 专项。改变信任边界或需要向外传输时重新评估。

## Acceptance Criteria

- [x] 超过上限的笔记和检索命中均可浏览，旧标注可定位。
- [x] 批量收藏仅刷新一次，可恢复部分失败。
- [x] 备份列出缺源并记录成功，确认恢复前展示内容与空间，取消保留原数据。
- [x] 找回已删除的对话和回复并重建搜索。

## Files And Steps

按上述范围依次修改 SQLite 消息读写、LocalLibrary、LocalData、Tauri IPC、阅读笔记、记忆和设置，补充相关场景和契约，独立只读审查后复验阻塞项。

## Checks

Rust 真实资料库集成、规模基准、Svelte 与 Linux Tauri 专项、工作流门。

规模测量使用隔离目录，运行：

```bash
mise exec -- cargo test -p atha-backend --test library_organization --test message_reading measure_large_ -- --ignored --nocapture --test-threads=1
app=$(mise run linux:run -- --build-only)
mise run reader:verify -- memory-scale --application "$app"
mise run reader:verify -- long-chapter --application "$app"
out=$(mktemp -d)
python3 scripts/tests/reader-linux-epub.py "$out/sample.epub" --formulas 1000
mise run reader:verify -- formula --application "$app" --formula-epub "$out/sample.epub" --formula-metadata "$out/sample.json"
```

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `6`
- Unchanged-delta limit: `2`
- Human stop: 真机、私人书库、外部服务、发布须另获授权。

## Rollback

回退阶段提交。保留原数据库、归档与恢复日志格式，恢复仍由事务和既有回滚路径处理。

## Approval

用户已同意按评估的前四阶段在整合分支串行实施本地功能、验证与只读独立审查，暂缓外发。

## Result

- iteration 1；review findings：压测中高命中检索耗时较长；repair：先取分页身份，再加载引文和正文；validation cases：五个记忆查询专项、两项大规模基准、书架、记忆、设置、长章和合成公式；remaining_delta：独立审查问题；evidence level：Linux 本地；stop reason：修复审查问题。
- iteration 2；review findings：竖屏返回丢页、刷新失败复用旧修订、批量写入与刷新结果混淆、恢复途中设置被覆盖、校时后恢复无法再备份；repair：同条件保留分页，按请求版本失效缓存，分离批量完成数，确认框等待恢复结束，恢复保留单调时间；validation cases：Rust 校时后归档恢复、预检与缺源、Svelte、Linux 书架收藏、原生预检取消与确认、1,003 条中回跳及恢复、360 像素窗口第 150 条笔记往返；remaining_delta：本地范围内无已知阻塞；evidence level：Linux WebKitGTK 和真实 SQLite；stop reason：通过。

## Review

5 项 blocking 已修复。两项 non-blocking 已处理：明确外层展开大小；当前对话在已加载页之外时，先返回当前对话再回复。

## Evidence And Residual Risks

Linux debug 单次基线（本地合成数据）：

- 1,000 / 5,000 册 TXT 书架读取分别为 17.8 / 87.6 ms。5,000 册中一次收藏 100 册并刷新用时 103.5 ms；登记代失效时只更新前 7 册。
- 50 版各 2,000 条根消息，另有一条含 2,000 条回复的对话。打开已存在的消息库 1.4 ms，读取该对话 15.1 ms，读取单书位置索引 24.2 ms。命中 10 万条的最近排序查询连续取 20 页，每页 200 条；先排序再读取命中内容后，后端 P95 从 2,047 ms 降至 440 ms。两轮均为同一生成规则，包含数据库连接，不含 IPC 和渲染。
- Linux Tauri 新建隔离会话到书架 780 ms，首次打开 12,000 行单章到正文可读 608 ms，翻页后返回书架 70 ms。WebDriver 服务进程组峰值 341,135,360 字节，包含应用及驱动。
- 公开生成的 EPUB 有 1,000 个 SVG 公式，全部加载，286 页。WebKitGTK 内核每场景预热 5 次、测量 20 次；横拖首次可观察更新 P95 28 ms，帧间隔 P95 17 ms，最大 18 ms，松手稳定 P95 290 ms。
- 隔离 Xvfb 中通过系统选择器实际导出、预检、取消并再次恢复一册样书。测试日志位于 artifacts/local/reader-integration/。

真实私人书库、Android 真机性能仍待单独授权与验收。
