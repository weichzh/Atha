# 记忆检索、标注定位与备份反馈

## Status

implemented

## Problem

记忆检索逐行转换消息主键。书内最近 1,000 条根消息之外的引文仍能检索，却不能可靠回跳和高亮。笔记位置按字符串比较，完整备份遇到异常时缺少可操作的反馈。

## Scope

在当前平台接口内优化检索、书内标注定位、位置排序和完整备份失败提示。保留版本隔离、原文校验、检索范围、结果上限及备份格式。

## Architecture Impact

none

## Acceptance Criteria

- [x] 常见词检索能按消息主键查找，原文、全部范围和短查询的匹配语义保持一致。
- [x] 同一版本超过 1,000 条根消息时，仍能从记忆回到较早的原文，显示和操作其高亮。
- [x] 按书中章节顺序和章内数值偏移排列引文。
- [x] 完整备份失败后说明处理办法，允许重试；取消不报错。

## Files And Steps

1. 在后端消息查询与集成测试中复现大数据集问题，调整 SQLite 关联条件。
2. 在阅读引擎和书内笔记中复用现有版本对话与定位器。
3. 在应用设置中处理备份失败，补充 Linux 阅读器定向检查，更新受影响的事实文档。

## Checks

- `cargo test --locked --offline -p atha-backend --test message_reading reading_memory`、`cargo test --locked --offline -p atha-backend --test local_data backup`。
- `mise exec -- node --test reader/app/tests/message-annotations.test.ts`：书序、无效 Locator、版本隔离、删除及重叠命中次序。
- `mise exec -- pnpm --dir reader/app check`、受影响文件的 rustfmt 与 ShellCheck、`bash scripts/check-workflow.sh --base origin/main`。
- 用 `mise run linux:run -- --build-only` 构建候选；分别执行 `mise run reader:verify -- <场景> --application "$app"` 的 `memory-scale`、`memory`、`settings` 与 `source-return`。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `4`
- Unchanged-delta limit: `1`
- Human stop: 需改变产品范围、外发或操作用户设备时停止。
- Per-iteration receipt: 在 Result 与 Evidence And Residual Risks 记录。

## Rollback

回退本分支对应提交，无需数据库迁移或还原用户数据。

## Approval

用户同意从 main 实施这四项本地优化。Material 改版（01c6aeb3）和自适应外壳（9c1a0c3c）暂缓，本批完成后再处理。

## Result

- Iteration: 1。
- Review findings: 基底 f44877cb 在 1,001 条根消息的书中能搜到最早的笔记，跳转却停在第 1 节且未打开对话。字符串比较将偏移 10 排在 2 之前。阅读记录无效时，设置页无失败反馈。
- Repair: 用十六进制检索键查找二进制消息主键。阅读器从同版本对话建立根消息和章节索引，按书中章节顺序与 UTF-16 偏移排序。设置页区分备份失败和取消，并在操作结束后恢复按钮。
- Validation cases: 5 项检索、4 项备份集成测试及上述四个 Linux 场景通过。旧笔记回跳至第二章，章内按 0、2、10 排序；点选并删除旧笔记后保留重叠高亮。无效阅读记录在 360 和 1,000 CSS px 宽度下均有提示。
- Remaining delta: 独立审查发现较早标注重叠时的命中顺序与跨页备份反馈仍需修正。
- Evidence level: 本地 Rust、SQLite、Svelte 静态检查及 Linux Tauri / WebKitGTK 调试构建。
- Stop reason: 进入审查修复。

### 重叠标注与备份状态

- Iteration: 2。
- Review findings: 三条重叠标注都退出最近列表后，点击重叠处可能打开创建较早的对话。切换主导航会清除备份错误。
- Repair: 对列表外的根消息，按整条对话中最近的消息更新时间降序、根消息身份升序处理命中。设置页跨标签保留备份状态。补充跨章排序和重叠区域点击用例。
- Validation cases: 三项定位器与对话集成测试通过。Linux `settings` 通过；在隔离的 GTK 保存窗口中验证取消、重试与导出。
- Remaining delta: `memory-scale` 发现关闭“本章”再从正文点选“对话”时，面板仍显示整章的三条引文。
- Evidence level: Node、Linux WebKitGTK、GTK 原生文件选择器。
- Stop reason: 修复从正文打开对话时的范围。

### 从正文打开当前对话

- Iteration: 3。
- Review findings: 关闭笔记工作区时保留了上一次的章节范围。
- Repair: 关闭时重置为“当前”；临时查看原文并返回对话时仍保留原有状态。
- Validation cases: Linux `memory-scale` 用 1,003 条根消息验证最近列表外三条重叠引文。点重叠处只打开最近收到回复的对话，删除另一条后其余高亮保留。`source-return` 通过。在原生保存窗口等待期间切走再返回，备份和恢复按钮仍禁用；操作失败后新打开的设置页收到缺少原书提示。
- Remaining delta: 本批本地验收项均已通过。
- Evidence level: Linux Tauri / WebKitGTK，Wayland 与隔离 Xvfb。
- Stop reason: 已完成批准的本地优化。

## Review

- Blocking: 对 551dd9a4 的独立只读审查指出，最近列表之外的重叠标注可能命中错误对话。第 2、3 轮已修复并验证。
- Non-blocking: 已保留跨页备份状态，补测书序和重叠命中。排序按存储的 Locator 判断位置是否有效，实际正文匹配由回跳和高亮负责。
- Out-of-scope: 未发现需另立任务的审查问题。

## Evidence And Residual Risks

- 在 Linux 内存 SQLite 3.54.1 中用项目 schema 和查询、1,001 条合成根消息对照 f44877cb。每种查询各预热 1 次，交替执行 5 次，计时从执行 SQL 到取完结果。全部范围搜索“共同引文”的中位耗时从 716.65 ms 降至 4.41 ms；原文范围从 734.20 ms 降至 4.39 ms；短词“引文”从 324.92 ms 降至 3.92 ms。逐行比较结果及次序一致。数据只覆盖 SQL 查询和取值。
- 在独立 Xvfb、临时资料库和 GTK 保存窗口中验证了缺少源文件的提示、取消后清除旧错误、重新导入原书后导出成功；导出的 `.atha-data` 可读且通过 ZIP 校验。原生回跳专项覆盖 360、1,000、1,600 CSS px。各轮候选与记录保存在 `artifacts/local/reading-memory/`。
- 本次未在 Windows WebView2、Android 真机或用户书库上验证。打开书籍时仍加载该版本的完整对话，超大书库的首次打开耗时需另行测量。
