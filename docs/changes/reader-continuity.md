# 保留笔记草稿与阅读上下文

## Status

implemented

## Problem

关闭工作区或退出会丢失未发送的文字；读者需要找回跳转前的位置，知道哪些文件未导入，修复原文关联。

## Scope

本地自动草稿与主动放弃、跳转前进后退、阅读计时、导入逐项失败信息、引用定位和手动重选原文。

## Architecture Impact

present

- Design purpose: 保留笔记草稿与阅读上下文。
- Drivers / quality scenarios: 按版本与对话恢复草稿，提交成功或主动放弃后清除；跳转可往返，工具暂停计时；导入失败显示文件名及原因，引用可定位，重选保留历史。
- Modules / Interfaces / Seams / Adapters: ReaderEngine、ReaderView、NotesWorkspace、MessageComposer、LibraryView 与本地导入命令。
- Candidate and tradeoffs: 复用现有存储、平台桥和阅读工作区，保持同一份书籍与消息身份；相较新建独立资料库可减少数据迁移与重复维护。
- Evidence / ADR / review trigger: Svelte 检查、Linux 实际导入、阅读和笔记专项。改变信任边界或需要向外传输时重新评估。

## Acceptance Criteria

- [x] 按版本与对话恢复草稿，提交成功或主动放弃后清除。
- [x] 跳转可往返，工具暂停计时。
- [x] 导入失败显示文件名及原因，引用可定位，重选保留历史。

## Files And Steps

按上述范围依次修改 ReaderEngine、ReaderView、NotesWorkspace、MessageComposer、LibraryView 与本地导入命令，补充相关场景和契约，独立只读审查后复验阻塞项。

## Checks

Svelte 检查、Linux 实际导入、阅读和笔记专项、工作流门。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `6`
- Unchanged-delta limit: `2`
- Human stop: 真机、私人书库、外部服务、发布须另获授权。

## Rollback

回退阶段提交。设备草稿单独保存，不改动消息数据库。

## Approval

用户已同意按评估的前四阶段在整合分支串行实施本地功能、验证与只读独立审查，暂缓外发。

## Result

- iteration 1；review findings：跨窗口恢复的 Markdown 草稿占用原可视编辑器；repair：专项验证主动放弃后再输入；validation cases：Linux Tauri source-return、settings、workspace，原文草稿刷新恢复、长回复重开、引用消息定位、重选后保留两版快照、目录跳转往返、拖放导入明细；remaining_delta：独立审查意见；evidence level：原生；stop reason：继续修复。
- iteration 2；review findings：跨对话撤销、同线程引用、失效链接回退、读写失败说明；repair：按版本隔离编辑器、保留上下文、以实际位置计入历史、补齐导入说明并隔离坏草稿；validation cases：Svelte、构建、source-return、聚焦窗口阅读与笔记计时；remaining_delta：无已知阻塞；evidence level：Linux WebKitGTK；stop reason：通过。

## Review

只读审查的 4 项 blocking 和 2 项 non-blocking 已处理。

## Evidence And Residual Risks

隔离 Xvfb 聚焦测试：打开笔记前累计 836 ms，停留 1.2 秒后仍为 836 ms，恢复阅读后增加到 1,565 ms。日志及截图见 artifacts/local/reader-integration/ 和 reader-linux-ui/。手动文件选择和拖放共用结果界面；系统文件关联启动仍沿用现有打开流程。设备 WebView 配额不足时提示保全未发送正文。
