# 第三方声明

Atha 包含以下第三方资产。它们保留各自的版权与许可证，不因 Atha 采用 AGPL-3.0-or-later 而被重新许可。

## 手机书架

[Framework7](https://framework7.io/) 和 [Framework7 Svelte](https://framework7.io/svelte/) 9.4.0 使用相同的 [MIT 许可](LICENSES/framework7-MIT.txt)。
[Swiper](https://swiperjs.com/) 12.2.0 使用 [MIT 许可](LICENSES/swiper-MIT.txt)。

## Kindle 直接依赖

- `boko 0.5.0`：GPL-3.0-or-later；上游：<https://crates.io/crates/boko/0.5.0>；固定源码：<https://github.com/zacharydenton/boko/tree/8f412fb1a507399bce320d591feb517467cdb5f7>
- Atha 以 `default-features = false` 使用未修改的 crates.io 发布包；共享 `reader::huffcdic` 的解码与尾部裁剪改编自 `boko 0.5.0`，保留 GPL-3.0-or-later。普通书籍和经典 Kindle 词典共同使用该实现。
- `web_atoms 0.2.5`：MIT OR Apache-2.0；Copyright (c) 2014 The html5ever Project Developers；上游：<https://crates.io/crates/web_atoms/0.2.5>。Atha 只用其未修改的 HTML5 命名字符表；许可全文见 [MIT](LICENSES/web_atoms-MIT.txt) 和 [Apache-2.0](LICENSES/Apache-2.0.txt)。

GPL-3.0-or-later 全文见 `LICENSES/GPL-3.0-or-later.txt`。

## 离线词典

- `mdict-rs 0.1.4`：AGPL-3.0-only；上游：<https://crates.io/crates/mdict-rs/0.1.4>；固定源码：<https://github.com/Initsnow/mdict-rs/tree/d4bc67d1128e9561a27b714f085ad970dfed6c09>；Atha 启用其 `lzo` feature，未修改上游源码。
- `reader::dictionary` 的 INDX/TAGX 行为参考了 `libmobi 0.12`，未复制其源码。固定参考源码：<https://github.com/bfabiszewski/libmobi/tree/85dcfe803fc2a21020ddcf15c3eb66b93d388add>。

`mdict-rs` 与 Atha 的 AGPL-3.0 许可全文见根目录 `LICENSE`；`boko` 的 GPL-3.0-or-later 全文见 `LICENSES/GPL-3.0-or-later.txt`。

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
