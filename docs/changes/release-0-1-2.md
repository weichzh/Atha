# Atha 0.1.2 发版

## Status

implemented

## Problem

自 `v0.1.1` 起，主线已加入书架、记忆与阅读界面的多项变化，另有紧凑书架工具栏和全应用 Fluent 图标待合入。需统一版本，并验证最终发布的包。

## Scope

按默认 `0.1.x` 补丁线发布 `v0.1.2`：GitHub 源码及 Linux x86_64 的 `Atha_0.1.2_amd64.AppImage`，沿用上版平台范围。不发布 Windows 或 Android 安装包，不修改日用书库。

## Architecture Impact

none

## Acceptance Criteria

- Rust workspace、锁文件、前端和 Tauri 版本均为 0.1.2；标签基于受审且合入的代码。
- 实际 AppImage 通过包入口、文件关联、书架和阅读工作区；以公开 0.1.1 包和原创夹具验证更换 AppImage 后书库可读，原数据未清空。
- GitHub Release 引用对应的主线标签并分发同一已验收包；资产大小及传输校验值与验包记录一致。

## Files And Steps

上一发布标签 `v0.1.1`（`cf28e31a`）。上游验收基底为 `fd5c01df`，加入 `30c56cab` 书架工具栏、`9d91638f` Fluent 图标和发版元数据。具体包及证据以 [GitHub Release](https://github.com/weichzh/Atha/releases/tag/v0.1.2) 和本地发布收据为准。

## Checks

锁定配置检查、主线候选门、实际 AppImage 验包、隔离 Linux 原生书架与阅读工作区、0.1.1 → 0.1.2 资料连续性和发布资产完整性。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 实包或升级验收失败时停止发布，不写入日用配置或书库。

## Approval

用户授权合入并发版，未要求提高主版本／次版本或扩大上版平台范围。

## Rollback

发布前停在候选；发布后需要切回时保留原资料与 `v0.1.1` 的包，不改写既有标签或安装目录。

## Result

- 迭代 1（分数缩放）：0.1.1 与首个 0.1.2 AppImage 都在 XWayland 文件关联冷启报 `image-load`；未打包的 0.1.2 用 X11 同样复现，Wayland 通过。WebKitGTK 在 2.5 DPR 下将自检用的 598×130 CSS px 固有尺寸提示布局为 747.5×162.5 CSS px。修复用同栏中的 CSS 对照检查默认尺寸，保留非零、宽高比及书源／用户样式覆盖的断言；不改图片样式、书籍校验或发版门。
- 从 `5f1d286f` 构建的 AppImage 在 GNOME XWayland／WebKitGTK 通过实包文件关联冷启、重复投递、普通启动和日志隐私。同包在隔离 Xvfb／WebKitGTK 通过书架和阅读工作区；Xvfb 用于准确设置测试的 CSS 视口尺寸。Chromium 公式占位与延迟失败专项通过。
- 用 GitHub 的 0.1.1 AppImage 在隔离资料目录导入并收藏原创文本，换成 0.1.2 的同一待发布包后，书籍版本、收藏和标签均保留，正文可打开。待上传制品为 163,564,024 字节；上线凭据以 GitHub Release 标签和资产为准。

## Review

产品切片各自完成独立审查；分数缩放自检修复经过独立只读审查，无阻塞。

## Evidence And Residual Risks

仅发布验收过的 Linux x86_64 制品；Windows／Android 不作为本次发布制品。
