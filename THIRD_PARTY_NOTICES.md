# 第三方声明

Atha 包含以下第三方资产。它们保留各自的版权与许可证，不因 Atha 采用 AGPL-3.0-or-later 而被重新许可。

## Readest 对页卷曲

- `reader/app/src/lib/engine/spread-fold.ts` 和 `webgl-page-curl.ts` 的对页着色分支改编自 [Readest `pageCurl.ts`](https://github.com/readest/readest/blob/c3a95ba7b35c013baa644358669d28bd55efaba8/apps/readest-app/src/utils/pageCurl.ts)（Readest 贡献者，AGPL-3.0-only，许可全文见根目录 `LICENSE`）。Atha 将其折线、半径和背面映射接入自己的绘制、导航和降级逻辑；未引入 Readest 应用或运行时依赖。

## Kindle 直接依赖

- `boko 0.5.0`：GPL-3.0-or-later；上游：<https://crates.io/crates/boko/0.5.0>；固定源码：<https://github.com/zacharydenton/boko/tree/8f412fb1a507399bce320d591feb517467cdb5f7>
- Atha 以 `default-features = false` 使用未修改的 crates.io 发布包；共享 `reader::huffcdic` 的解码与尾部裁剪改编自 `boko 0.5.0`，保留 GPL-3.0-or-later。普通书籍和经典 Kindle 词典共同使用该实现。
- `web_atoms 0.2.5`：MIT OR Apache-2.0；Copyright (c) 2014 The html5ever Project Developers；上游：<https://crates.io/crates/web_atoms/0.2.5>。Atha 只用其未修改的 HTML5 命名字符表；许可全文见 [MIT](LICENSES/web_atoms-MIT.txt) 和 [Apache-2.0](LICENSES/Apache-2.0.txt)。

GPL-3.0-or-later 全文见 `LICENSES/GPL-3.0-or-later.txt`。

## 离线词典

- `mdict-rs 0.1.4`：AGPL-3.0-only；上游：<https://crates.io/crates/mdict-rs/0.1.4>；固定源码：<https://github.com/Initsnow/mdict-rs/tree/d4bc67d1128e9561a27b714f085ad970dfed6c09>；Atha 启用其 `lzo` feature，未修改上游源码。
- `reader::dictionary` 的 INDX/TAGX 行为参考了 `libmobi 0.12`，未复制其源码。固定参考源码：<https://github.com/bfabiszewski/libmobi/tree/85dcfe803fc2a21020ddcf15c3eb66b93d388add>。

`mdict-rs` 与 Atha 的 AGPL-3.0 许可全文见根目录 `LICENSE`；`boko` 的 GPL-3.0-or-later 全文见 `LICENSES/GPL-3.0-or-later.txt`。

## CodeMirror 6

- 直接依赖：`codemirror 6.0.2`、`@codemirror/lang-css 6.3.1`、`@codemirror/language 6.12.4`、`@codemirror/lint 6.9.7`、`@lezer/highlight 1.2.3`。
- 锁定的配套包：`@codemirror/autocomplete 6.20.3`、`@codemirror/commands 6.10.4`、`@codemirror/search 6.7.1`、`@codemirror/state 6.7.1`、`@codemirror/view 6.43.8`，以及 `@lezer` parser packages。
- 上游：<https://codemirror.net/>；许可证：MIT；本地修改：无，Atha 只在 CSS 模块页按需组合公开扩展 API。

```text
MIT License

Copyright (C) 2018-2021 by Marijn Haverbeke <marijn@haverbeke.berlin> and others

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Markdown / TXT 直接依赖

- `pulldown-cmark 0.13.4`：MIT；Copyright 2015 Google Inc.；上游：<https://crates.io/crates/pulldown-cmark/0.13.4>
- `chardetng 1.0.0`：Apache-2.0 OR MIT；Copyright Mozilla Foundation；上游：<https://crates.io/crates/chardetng/1.0.0>
- `encoding_rs 0.8.35`：`(Apache-2.0 OR MIT) AND BSD-3-Clause`；Copyright Mozilla Foundation；其 WHATWG 数据版权归 Apple、Google、Mozilla、Microsoft 组成的 WHATWG；上游：<https://crates.io/crates/encoding_rs/0.8.35>
- `regex 1.13.1`：MIT OR Apache-2.0；Copyright 2014 The Rust Project Developers；上游：<https://crates.io/crates/regex/1.13.1>

Apache-2.0 全文见 `LICENSES/Apache-2.0.txt`；MIT 全文见本文末尾。`encoding_rs` 所含 WHATWG 数据的 BSD-3-Clause 声明如下：

```text
Copyright © WHATWG (Apple, Google, Mozilla, Microsoft).

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## Tauri 桌面单实例

- `tauri-plugin-single-instance 2.4.5`：MIT OR Apache-2.0；上游：<https://crates.io/crates/tauri-plugin-single-instance/2.4.5>；本地修改：无，只在 Windows 和 Linux 启用，不启用 deep-link。许可全文见 [MIT](LICENSES/tauri-plugin-single-instance-MIT.txt) 和 [Apache-2.0](LICENSES/Apache-2.0.txt)。
- Linux D-Bus transport 由插件依赖的 `zbus 5.19.0` 提供，采用 [MIT 许可](LICENSES/zbus-MIT.txt)；上游：<https://crates.io/crates/zbus/5.19.0>。

## Gradle Wrapper 8.14.3

- 本地文件：`reader/app/src-tauri/gen/android/gradle/wrapper/gradle-wrapper.jar`
- 上游源码：[`gradle/gradle` v8.14.3 wrapper-main](https://github.com/gradle/gradle/tree/v8.14.3/platforms/core-runtime/wrapper-main)
- 许可证：Apache-2.0；全文见 `LICENSES/Apache-2.0.txt`
- 本地修改：无；由 Tauri Android 工程生成器写入

## UI 原语与浮层定位

- `bits-ui 2.22.0`：MIT；Copyright (c) 2023 Hunter Johnston；上游：<https://github.com/huntabyte/bits-ui>；本地修改：无，Atha 在 Svelte 5 应用组件中使用其无头控件（AlertDialog、Slider、Select、Switch）并提供语义样式。
- `@floating-ui/dom 1.8.0`：MIT；Copyright (c) 2021-present Floating UI contributors；上游：<https://github.com/floating-ui/floating-ui>；本地修改：无，用于选区工具条与单书菜单定位。

## shadcn-svelte

- `reader/app/src/lib/components/ui/` 中的 Button、Slider 和 RadioGroup 改编自 [shadcn-svelte Maia 注册表](https://github.com/huntabyte/shadcn-svelte/tree/23daf0e26e65e247e49a18b9757b19c4f95437e0/docs/static/registry/styles/maia)。保留控件结构和 Bits UI 交互，改用 Atha 的主题变量和局部 CSS。
- `LibraryView.svelte` 的 Tabs、Input Group 与 `ShelfOrderMenu.svelte` 的 Dropdown Menu 也改编自同一 Maia 注册表。
- 许可证：MIT；[上游版权及许可全文](LICENSES/shadcn-svelte-MIT.txt)。

## Microsoft Fluent System Icons

- 应用图标目录：[`reader/assets/fluent-icons.json`](reader/assets/fluent-icons.json)。`source` 逐项记录上游 SVG 路径；静态阅读模板与书页图片错误标记由同一目录生成。
- 保留的独立静态资源：`reader/assets/bookmark-24-regular.svg`。上游文件：[`ic_fluent_bookmark_24_regular.svg`](https://github.com/microsoft/fluentui-system-icons/blob/9e9a1766ae48f4a138fed896b25a59a5f6619230/assets/Bookmark/SVG/ic_fluent_bookmark_24_regular.svg)
- 上游版本：`9e9a1766ae48f4a138fed896b25a59a5f6619230`
- 许可证：MIT
- 本地修改：应用目录保留原始路径与填充规则，统一以 `currentColor` 渲染，略去固定深色填充；独立书签 SVG 仅调整 XML 空白。

以下版权与许可文本原样取自该版本的上游 `LICENSE`：

```text
MIT License

Copyright (c) 2020 Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
