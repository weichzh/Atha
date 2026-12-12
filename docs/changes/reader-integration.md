# 整合阅读界面与本地可靠性修复

## Status

accepted

## Problem

两套界面候选共改 15 个文件，覆盖备份、导航与笔记等相同交互。需要一套可继续开发的界面，并保留已验收的阅读可靠性修复。

## Scope

在本地整合分支上保留第一批 eb5d7ccd，采用 01c6aeb3 的 Material 默认组件、经典导航和外观偏好，从 9c1a0c3c 选取未覆盖的自适应与开发环境修复。两个原工作树独立保留。

## Architecture Impact

present

- Design purpose: 同一应用与数据路径支持宽窄窗口。
- Drivers / quality scenarios: 原文选区、设置、书架、记忆导航、返回和焦点在 Linux 上可操作。
- Modules / Interfaces / Seams / Adapters: 应用壳与 Material 组件，沿用原候选的固定依赖和许可证；阅读内核接口不变。
- Candidate and tradeoffs: 复用既有导航偏好，避免组合两套覆盖同一操作的控件。
- Evidence / ADR / review trigger: 对照原生专项与既有候选，变更渲染路径或数据契约前复查。

## Acceptance Criteria

- [ ] 原文回跳、位置排序、高亮、重叠选择及备份反馈保持可用。
- [ ] 实际操作主导航切换及重启、目录、设置和书架；宽窄屏无操作遮挡。

## Files And Steps

1. 先整合 Material 与可靠性修复，选择性复用自适应布局与开发模式样式加载。
2. 同步专项脚本和事实文档，按场景复核原生交互。

## Checks

Svelte、生产前端构建、Linux Tauri 定向场景、工作流门。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `6`
- Unchanged-delta limit: `2`
- Human stop: 需要外发、设备或私人书库时单独确认。

## Rollback

回退整合分支上对应阶段的提交，原候选仍保留。

## Approval

用户同意暂缓外发，保留原分支，以第一批和 Material 形成本地整合分支，按原评估的前四阶段串行实施并做只读独立审查。后续各阶段按变更协议分别记录。

## Result

待验收。

## Review

待独立审查。

## Evidence And Residual Risks

记录本地候选与平台覆盖。
