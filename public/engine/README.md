# 象棋引擎资源

本目录包含「墨影棋局」人机对弈使用的 WebAssembly 象棋引擎：

- **葵花鱼（KuihuaFish）**：皮卡鱼（Pikafish）2026-09-06 的修改版，使用 Fairy-Stockfish 的中国象棋 NNUE 网络。
- 引擎以 GPL-3.0-or-later 发布，许可证全文见 [COPYING.md](COPYING.md)。
- 对应源码与修改说明见 [SOURCE.md](SOURCE.md)。
- 中国象棋 NNUE 网络 `xiangqi-c07e94a5c7cb` 由皮卡鱼开发组训练，以 CC0 公有领域发布，见 [NNUE-LICENSE.md](NNUE-LICENSE.md)。

文件说明：

| 文件 | 用途 |
| --- | --- |
| `kuihuafish.js` / `kuihuafish.wasm` | SIMD 单线程 WebAssembly 引擎 |
| `kuihuafish-nosimd.js` / `kuihuafish-nosimd.wasm` | 不支持 SIMD 时的回退版本 |
| `xiangqi-net.data` | gzip 压缩的中国象棋 NNUE 网络，加载时在 Worker 中解压 |

来源：npm 包 `xiaokuihua-engine-xiangqi@1.0.1`（<https://www.kuihuaqi.cn>）。
