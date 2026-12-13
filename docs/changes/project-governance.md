# 简化 Atha 的开发规则

## Status

accepted

## Problem

日常修改受固定文档、审批和检查流程限制，历史实现也容易影响新设计。

## Scope

用户已批准仅调整 Atha 的项目规则、产品上下文和对应工具。保留现有应用、数据、分支及历史验收资料。

## Architecture Impact

none

## Acceptance Criteria

在真实 Git 仓库中验证代码可独立提交，长文档与自由格式交接可用，候选差异、空白错误和工作区检查继续有效。

## Files And Steps

精简项目入口、同步开发指南与检查命令，移除固定变更模板和文档长度限制。迁移结束后从 Git 追溯本记录。

## Checks

Git 集成测试、Bash 和 PowerShell 入口、独立审查。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: 3
- Unchanged-delta limit: 2
- Human stop: 超出本项目或需外发。

## Result

待验证。

## Review

待审查。

## Evidence And Residual Risks

验证限定于本地。
