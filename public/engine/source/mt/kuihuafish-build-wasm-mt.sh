#!/bin/bash
# KuihuaFish -> multi-threaded WebAssembly (Emscripten pthreads, WebAssembly SIMD), for pages that
# are cross-origin isolated (COOP/COEP headers: the web app's standalone edition, 2026-12-03).
#   ./build-wasm-mt.sh  -> ../out/kuihuafish-mt.js / kuihuafish-mt.wasm
# Same code and network as the single-threaded build, without SINGLE_THREAD: the search runs on
# std::threads (pthreads in Web Workers) and the UCI loop keeps waiting for commands (Asyncify)
# on the module's own thread, so output from the search threads is delivered while it waits.
set -e
EMSDK_ENV=${EMSDK_ENV:-/home/user/build/emsdk/emsdk_env.sh}
OUTDIR=${OUTDIR:-../out}
source "$EMSDK_ENV" >/dev/null 2>&1
cd "$(dirname "$0")"
SRCS=$(find . \( -path './external' -o -path './universal' -o -path './temp_builds' -o -path './wasm-obj' \) -prune -o -name '*.cpp' -print | sed 's|^\./||' | sort)
CXXFLAGS="-std=c++17 -O3 -funroll-loops -DNDEBUG -DIS_64BIT -DNO_PREFETCH -DUSE_POPCNT -DNO_ZSTD -fno-exceptions -Wno-deprecated -pthread -msimd128 -msse -msse2 -msse3 -mssse3 -msse4.1 -DUSE_SSE2 -DUSE_SSSE3 -DUSE_SSE41"
OUT=kuihuafish-mt
mkdir -p wasm-obj/mt "$OUTDIR"
OBJS=""
for f in $SRCS; do
  o=wasm-obj/mt/$(echo $f | tr '/' '_' | sed 's/\.cpp$/.o/')
  em++ $CXXFLAGS -c $f -o $o &
  OBJS="$OBJS $o"
  while [ $(jobs -r | wc -l) -ge ${JOBS:-4} ]; do sleep 0.2; done
done
wait
LINKDIR=wasm-obj/mt/link
mkdir -p $LINKDIR
em++ $CXXFLAGS $OBJS -o $LINKDIR/$OUT.js \
  --pre-js emscripten/preamble.js \
  -s MODULARIZE=1 -s EXPORT_NAME=KuihuaFish -s ENVIRONMENT=web,worker,node \
  -s ASYNCIFY=1 -s 'ASYNCIFY_IMPORTS=["emscripten_utils_getline_impl"]' \
  -s ASYNCIFY_IGNORE_INDIRECT=1 \
  -s 'PTHREAD_POOL_SIZE=Math.min(64,Math.max(2,(typeof navigator!=="undefined"&&navigator.hardwareConcurrency)||4))' \
  -s ALLOW_MEMORY_GROWTH=1 -s INITIAL_MEMORY=134217728 -s MAXIMUM_MEMORY=2147483648 -s STACK_SIZE=8388608 -s DEFAULT_PTHREAD_STACK_SIZE=8388608 \
  -s FILESYSTEM=1 -s FORCE_FILESYSTEM=1 -s 'EXPORTED_RUNTIME_METHODS=["FS","HEAPU8"]' \
  -s ALLOW_UNIMPLEMENTED_SYSCALLS -s ASSERTIONS=0 --closure 0
cp $LINKDIR/$OUT.js $LINKDIR/$OUT.wasm "$OUTDIR"/
ls -la "$OUTDIR/$OUT.js" "$OUTDIR/$OUT.wasm"
