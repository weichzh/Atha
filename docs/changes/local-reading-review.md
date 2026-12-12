# 导出 Markdown、双向引用与阅读回顾

## Status

implemented

## Problem

笔记只能作为归档交换或复制片段，难以回看讨论关系和跨书积累。

## Scope

本地 Markdown 导出、可粘贴回到准确消息的稳定链接、同书引用与被引用导航、重读线索、去年今日、未回复的问题、单书时间线和跨书相关引文。

## Architecture Impact

present

- Design purpose: 导出 Markdown、双向引用与阅读回顾。
- Drivers / quality scenarios: 导出全书或单个对话，保留书名、作者、章节、原文、时间、回复层级和稳定链接，保留原归档入口；可从当前消息查看引用和被引用并定位，跳过不可见内容；可按最近再讨论、去年今日、未回复的问题、单书时间线和跨书相关引文回顾，可翻页并返回原文。
- Modules / Interfaces / Seams / Adapters: MessageStore 查询、Tauri 文件选择、笔记工作区与记忆页。
- Candidate and tradeoffs: 复用现有存储、平台桥和阅读工作区，保持同一份书籍与消息身份；相较新建独立资料库可减少数据迁移与重复维护。
- Evidence / ADR / review trigger: 本地真实数据、Linux Tauri 定向验证、Svelte 检查与独立只读审查。改变信任边界或需要向外传输时重新评估。

## Acceptance Criteria

- [x] 导出全书或单个对话，保留书名、作者、章节、原文、时间、回复层级和稳定链接，保留原归档入口。
- [x] 可从当前消息查看引用和被引用并定位，跳过不可见内容。
- [x] 可按最近再讨论、去年今日、未回复的问题、单书时间线和跨书相关引文回顾，可翻页并返回原文。

## Files And Steps

按上述范围依次修改 MessageStore 查询、Tauri 文件选择、笔记工作区与记忆页，补充相关场景和契约，独立只读审查后复验阻塞项。

## Checks

本地真实数据、Linux Tauri 定向验证、Svelte 检查与独立只读审查、工作流门。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `6`
- Unchanged-delta limit: `2`
- Human stop: 真机、私人书库、外部服务、发布须另获授权。

## Rollback

回退该阶段提交。查询和导出均使用现有记录，不迁移存储，不注册操作系统协议。

## Approval

用户已同意按评估的前四阶段在整合分支串行实施本地功能、验证与只读独立审查，暂缓外发。

## Result

- iteration 1；review findings：导出上下文和保存状态存在歧义；repair：实现按版本导出、双向引用、消息链接与阅读回顾；validation cases：真实 SQLite 六个检索场景、Linux Tauri memory、source-return、系统对话框导出；remaining_delta：导出范围、反馈可见性、排序与截断；evidence level：Linux 本地；stop reason：继续修复。
- iteration 2；review findings：新草稿误带旧对话、分栏看不到保存失败、旧回复恢复干扰排序、预览截断表情；repair：仅导出明确选中且已保存的对话，笔记内显示结果，按正文修订时间回顾，按码点截断；validation cases：重新选择原文草稿的菜单、拒绝同名文件并保留原内容、全书及单对话导出、嵌套回复链接、恢复旧回复、Unicode 与不可信内容；remaining_delta：本地范围无已知阻塞；evidence level：Linux WebKitGTK 与 SQLite；stop reason：通过。

## Review

独立只读审查的两项 blocking 和两项 non-blocking 已处理。

## Evidence And Residual Risks

Linux WebKitGTK 实测 360 与 1,000 CSS 像素窗口下的回顾、挑书、被引用导航及链接返回；在隔离 Xvfb 中通过系统文件选择器实际导出含 1,003 条根消息的全书 Markdown、单对话 Markdown 与 ZIP，并核对原文、作者、章节、回复层级和链接。原生记录见 artifacts/local/reader-integration/。将消息链接粘贴到「记忆」搜索框即可定位原记录。PCT-AL10 的 6e640e98 经系统文件选择器将公开样书的全书笔记导出到下载目录，读回 Markdown 核对了两条根消息、一条回复及四个链接。私人书库仍待另行授权。
