# 多线程引擎（单机版用，2026-12-03）

单机版（`src/app/edition.ts`，`npm run package:standalone`）在本地服务器发送 COOP/COEP 响应头、页面“跨源隔离”时，三个引擎加载多线程版本（Emscripten pthreads，Web Worker 里的 SharedArrayBuffer）。引擎、版本和神经网络都和单线程版相同，只是编译方式不同；B站 Toy 版不打包这些文件（`scripts/package.mjs`）。Emscripten 7.0.1。

## 共同的一步：线程 worker 加载引擎自己的脚本

Emscripten 新建线程 worker 时用“当前脚本”的地址；引擎是在我们的 worker（`kh-worker.js` 等）里用 importScripts 载入的，当前脚本是 worker 本身，线程 worker 会载错文件而卡住。所以编出来的胶水 JS 里改一处，让页面可以指定：

```bash
sed -i 's/var pthreadMainJs=_scriptName/var pthreadMainJs=Module["pthreadMainJs"]||_scriptName/' <引擎>-mt.js
```

worker 创建模块时传 `pthreadMainJs: '<引擎>-mt.js'`。

## 葵花鱼（`engine-kuihuafish/kuihuafish-mt.*`，GPL-3.0）

源码同 `public/engine-kuihuafish/SOURCE.md`（Pikafish-2026-09-06 + kuihuafish.patch），用 `kuihuafish-build-wasm-mt.sh`（放进 `src/` 运行）编译：不定义 `SINGLE_THREAD`，加 `-pthread`，线程池大小由页面传入（`poolSize`，线程数 + 2），UCI 循环照旧在模块自己的线程上用 Asyncify 等命令，搜索线程的输出在它等命令时送出。`kh-worker.js?mt=N` 设 `Threads N`、置换表至少 256 MB。

## KataGo（`engine-go/katago-mt.*`，MIT）

源码同 `public/engine-go/LICENSE.md` 说明的 v1.15.3 + 修改；`katago-kgapi.cpp` 是现在的 `wasm/kgapi.cpp`（新增 `kg_threads(n)`：搜索线程和神经网络服务线程各 n 个；多线程版同一时间只保留一种棋盘大小的评估器，线程来自预先建好的线程池），`katago-Makefile.mt` 放进 `cpp/wasm/` 后 `make -f Makefile.mt`（不定义 `KATAGO_SINGLE_THREAD`，加 `-pthread`，线程池 `3n + 2`）。`go-worker.js?mt=N`，N 最多 8。

## Rapfi（`engine-gomoku/rapfi-mt.*`，GPL-3.0）

源码同 `engine-src/gomoku/BUILD.md`（Rapfi 提交 1387d11 + rapfi-wasm.patch），用 Rapfi 自己的 CMake 多线程配置：

```bash
emcmake cmake -S Rapfi -B build-mt -DCMAKE_BUILD_TYPE=Release -DNO_MULTI_THREADING=OFF -DNO_COMMAND_MODULES=ON -DUSE_SSE=OFF -DUSE_AVX2=OFF -DUSE_AVX512=OFF -DUSE_BMI2=OFF -DUSE_VNNI=OFF -DUSE_WASM_SIMD=ON -DUSE_WASM_SIMD_RELAXED=OFF
cmake --build build-mt -j4   # -> rapfi-multi-simd128.js / .wasm，改名 rapfi-mt.*
```

这个配置用 `PROXY_TO_PTHREAD`：命令循环在单独的线程上，输出在命令发出之后才到，所以 `gomoku-worker.js?mt=N` 对有回答的命令（YXNBEST、YXBALANCEONE、YXSHOWFORBID、START）等到回答再继续，并设 `INFO thread_num N`。

## 实测（4 核云端机器，Chromium）

- 葵花鱼 3 线程约 135 万节点/秒（单线程约 60 万）；Node 里 4 线程约 185 万。
- KataGo 19 路 800 次搜索：1 线程 37 秒，4 线程 9.9 秒。
- 复盘页“深算这一步”：象棋 53 → 17 秒，围棋 37 → 12 秒，五子棋 37 → 14 秒。
