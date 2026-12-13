# Atha

Atha 是一个本地优先的个人阅读器项目。**当前仅阅读内核可用，没有可运行的应用前端。** 构建产物为内核库，无法用它启动或安装阅读应用。

## 工程入口

- [阅读内核](docs/architecture/READER-CORE.md)：正文解析、排版、搜索、定位和阅读状态。
- [Rust 后端](backend/atha-backend/)：本地书籍导入、书架、离线词典、消息存储与资料库恢复。
- [Windows 独立验证宿主](docs/decisions/ADR-0003-webview2-reader-host.md)：用 WebView2 验证阅读内核的兼容性、安全性和性能。

在已配置项目依赖的仓库根目录检查并构建内核库：

```bash
mise exec -- pnpm --dir reader/app check
mise exec -- pnpm --dir reader/app build
```

按改动范围选择[专项检查](docs/agents/workflow.md)。产品目标和需要保全的资料见[项目上下文](CONTEXT.md)，其他技术资料见[文档索引](docs/INDEX.md)。

## 许可证

除另有标注的第三方代码与资产外，Atha 第一方代码依据 GNU Affero General Public License v3.0 or later（SPDX：`AGPL-3.0-or-later`）授权，详见 [`LICENSE`](LICENSE)。第三方字体、书籍、词典、fixture 与用户内容保留各自许可或权利状态；仓库内已复制资产的版权与许可见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。
