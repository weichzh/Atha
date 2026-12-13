# Atha

Atha 是一个本地优先的个人阅读器项目。**当前仅阅读内核可用，没有可运行的应用前端。** 构建产物为内核库，无法用它启动或安装阅读应用。

产品目标和需要保全的阅读资产见[项目上下文](CONTEXT.md)。

## 工程入口

[Rust 后端](backend/atha-backend/)校验书籍，生成只含已声明资源的书根。宿主负责窗口、文件访问和权限检查。[阅读内核](docs/READER-CORE.md)在 WebView 中排版，按内容版本和文内位置恢复阅读。书名和页码都不足以确定原文位置。

- 写笔记或回到原文：[消息与引用](docs/MESSAGE-READING.md)说明如何保存引文、修订和快照。
- 修改存储：[消息数据库](docs/DATABASE.md)说明迁移和事务边界；[资料库恢复](docs/DATA-RECOVERY.md)说明备份范围、删书和中断恢复。
- 接入宿主：[平台与取证](docs/PLATFORM.md)记录 Windows、Linux 和 Android 的差异。
- 构建与测试：[开发与验收](docs/DEVELOPMENT.md)列出内核检查、公开样本和应用验收入口。

在仓库根目录构建并用 Chromium 验证阅读内核：

```bash
mise exec -- pnpm --dir reader/app test:kernel
```

## 许可证

除另有标注的第三方代码与资产外，Atha 第一方代码依据 GNU Affero General Public License v3.0 or later（SPDX：`AGPL-3.0-or-later`）授权，详见 [`LICENSE`](LICENSE)。第三方字体、书籍、词典、fixture 与用户内容保留各自许可或权利状态；仓库内已复制资产的版权与许可见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。
