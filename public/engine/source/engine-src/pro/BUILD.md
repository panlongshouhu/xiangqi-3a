# 桌面 V2.0 引擎的浏览器构建

SITE 使用这里的四套引擎。每套生成一对单线程 SIMD128 文件和一对多线程 SIMD128 文件。多线程版文件名含 `-mt`，通过 pthread 和 SharedArrayBuffer 搜索。桌面构建、WASM 上游源码和完整权重的来源分别记录在 `desktop/build-engines.sh`、`sources.json`、`networks.json`。

## 重建

使用 Linux 或 WSL，安装 Git、curl、Python 3.11+、CMake、Ninja 和 Emscripten SDK 7.0.1。此次使用官方 emsdk 发布号 `9146b21a8350e85c9934cf570f7a6ceb7470623b`，emcc 报告 `7.0.1-git (ac0578743420bcbe9a4f77d0b6599c25f8d43702)`。在独立工作区运行以下命令。

```bash
/path/to/emsdk/emsdk install 7.0.1
/path/to/emsdk/emsdk activate 7.0.1
source /path/to/emsdk/emsdk_env.sh
cd xiangqi-web
npm ci
JOBS=4 bash engine-src/pro/build.sh
node scripts/site-cdn-packages.mjs
node scripts/package-site.mjs --no-cdn-check
```

`build.sh` 也接受一个或多个引擎名，如 `JOBS=2 bash engine-src/pro/build.sh katago`。它逐个编译引擎和变体。Linux 进程亲和性、CMake、Emscripten 和 Binaryen 都受 `JOBS` 限制，取值为 1 至 4。此次 WSL 的进程树还由外层 `taskset -c 12-15 nice -n 10` 约束。设定 `WORK`、`INPUTS`、`OUTPUT` 可改工作、下载和产物目录。默认产物位于 `release/site-pro-inputs/<引擎>/`，下载的权重和上游源码包都要通过锁定的 SHA-256。

`build.sh` 给出了完整的 CMake 配置和构建命令，`CMakeLists.txt` 给出了各目标的编译、链接选项。在生成的 Ninja 构建目录运行 `ninja -t commands` 可查看每个翻译单元的完整命令。Emscripten 的线程入口使用项目已有的、经 SHA-256 校验的胶水脚本 Blob。

| 引擎 | Web 平台适配 |
| --- | --- |
| 皮卡鱼、Stockfish | 复用现有 UCI Asyncify 输入队列，单线程时同步执行搜索任务。WASM 的一块线性内存作为一个 NUMA 节点。使用上游完整评估代码，通过 MEMFS 装载原始 NNUE。皮卡鱼保留上游的 Zstandard 解码。 |
| Rapfi | 复用本仓库相同提交的 `engine-src/gomoku/rapfi-wasm.patch` 和上游 CMake。完整自由规则网和连珠黑白网直接按原名以 LZ4 写入 MEMFS，经典模型和配置来自桌面版。 |
| KataGo | v1.18.1 使用 Eigen 3.4.0 和 zlib 1.3.1 的 CPU 后端。围棋历史规则沿用上游分析入口的 `resolveHistoryModes`。单线程构建在搜索线程上直接进行 NN 推理，pthread 构建使用上游推理线程。Eigen 的 x86 汇编分支在 WASM 下使用等价 SIMD intrinsic。 |

## 生成与核对

四个包名和版本由 `site.config.json` 定义。生成器把原网按顺序切成 8 MiB 分块，记录逐块 SHA-256、原文件长度和 SHA-256。每个 GPL 包都包含相应的上游源码归档、构建脚本、补丁和许可证。围棋包还包含 Eigen、zlib 源码归档和各自许可证。皮卡鱼官方权重有单独的非商业使用许可，围棋 kata1 网络附 David J Wu 的网络许可全文。

常规打包会核对版本库中的 `engine-src/pro/manifest.json`。改动引擎、权重或编译工具后，为对应包设置新版本，运行 `node scripts/site-cdn-packages.mjs --write-manifest`，审查哈希差异和实测结果，再发布。只重新生成旧精简包可以用 `--small-only`。网站构建读取已审查的清单，只部署 Worker 和清单。引擎 JS、WASM 和网络分块均通过 CDN 提供。

## Chromium 验证

准备 `release/site` 和 `release/site-cdn`，安装 Playwright 和该版本的 Chromium，再运行 `node scripts/site-test/pro.mjs <输出目录>`。测试只监听本机回环地址，分别启动有隔离和无隔离的网站、跨源 CDN 和篡改分块的镜像。结果写入 `results.json`。可用 `CHROMIUM_PATH` 指向现成的 Chromium，或用 `SITE_TEST_PORT` 改连续的四个测试端口。

## 版本记录

- **xiaokuihua-engine-xiangqi-pro 1.0.1（2026-12-10）**：`pikafish.patch` 末尾加了 `src/position.cpp` 的 `detect_chases`（一将一捉按中国棋规判：只有一方将过军、不是每步都将时，这一方其余每步都新捉同一个子就判负；应将方不因捉判负；双方都将过军判和；长将、长捉不变）和 `src/misc.cpp` 的修改声明（`id author … modified 2026-12-10 for 小葵花下棋 (一将一捉)`）。和葵花鱼（`public/engine-kuihuafish/SOURCE.md` 第 8 条）、网页判棋规则（`src/core/repetition.ts`）一致。编译前先用旧补丁在云端重编，四个 JS/WASM 和已发布的 1.0.0 逐字节相同，再编新版本；`manifest.json` 里只有皮卡鱼的四个 JS/WASM 哈希变了，网络分块不变。Chromium 里单线程、多线程五种循环（一将一捉、一将一闲、长将、长捉、将军加闲着另有一子一直被攻击）都和网页规则一致，`bench` 节点数 1542605 → 1431348（和原生相同）。精简包 `xiaokuihua-engine-xiangqi` 同时升到 1.0.1（葵花鱼重新编译）。**两个包发布之前不要重新部署网站**：网站会按 1.0.1 去 CDN 取文件。
