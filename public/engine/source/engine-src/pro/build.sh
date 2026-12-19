#!/usr/bin/env bash
# Requires the activated Emscripten 7.0.1 SDK, Python 3, Git, CMake and Ninja.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
web=$(cd "$here/../.." && pwd)
work=${WORK:-"$web/release/site-pro-build"}
out=${OUTPUT:-"$web/release/site-pro-inputs"}
inputs=${INPUTS:-"$work/downloads"}
jobs=${JOBS:-4}
[[ "$jobs" =~ ^[1-4]$ ]] || { echo "JOBS must be between 1 and 4" >&2; exit 2; }
if [[ $(uname -s) = Linux ]]; then
  cpus=$(python3 -c 'import os, sys; print(",".join(map(str, sorted(os.sched_getaffinity(0))[:int(sys.argv[1])])))' "$jobs")
  taskset -pc "$cpus" "$$" >/dev/null
fi
export EMCC_CORES=$jobs BINARYEN_CORES=$jobs CMAKE_BUILD_PARALLEL_LEVEL=$jobs SOURCE_DATE_EPOCH=1796169600
export LC_ALL=C
version=$(emcc --version | head -1)
[[ "$version" =~ [[:space:]]7\.0\.1(-git)?([[:space:]]|$) ]] || { echo "Requires Emscripten 7.0.1, got $version" >&2; exit 2; }
mkdir -p "$work" "$out" "$inputs"
work=$(cd "$work" && pwd)
out=$(cd "$out" && pwd)
inputs=$(cd "$inputs" && pwd)
engines=("$@")
if [[ ${#engines[@]} = 0 ]]; then engines=(pikafish stockfish rapfi katago); fi
for engine in "${engines[@]}"; do
  case "$engine" in pikafish|stockfish|rapfi|katago) ;; *) echo "Unknown engine $engine" >&2; exit 2;; esac
  src=$(python3 "$here/prepare.py" "$engine" "$work" "$inputs")
  mkdir -p "$out/$engine"
  for mode in mt st; do
    name=$engine
    multi=OFF
    single=ON
    if [[ $mode = mt ]]; then name=$engine-mt; multi=ON; single=OFF; fi
    build="$work/build/$(basename "$src")-$mode"
    if [[ $engine = rapfi ]]; then
      emcmake cmake -S "$src/Rapfi" -B "$build" -G Ninja -DCMAKE_BUILD_TYPE=Release \
        -DNO_MULTI_THREADING="$single" -DNO_COMMAND_MODULES=ON -DUSE_SSE=OFF -DUSE_AVX2=OFF \
        -DUSE_AVX512=OFF -DUSE_BMI2=OFF -DUSE_VNNI=OFF -DUSE_WASM_SIMD=ON -DUSE_WASM_SIMD_RELAXED=OFF
      cmake --build "$build" --parallel "$jobs"
      js=$(find "$build" -type f -name 'rapfi*simd128.js' -print -quit)
      test -n "$js"
      cp "$js" "$out/$engine/$name.js"
      cp "${js%.js}.wasm" "$out/$engine/$name.wasm"
    else
      flags=()
      if [[ $engine = katago ]]; then
        flags+=("-DEIGEN=$(python3 "$here/prepare.py" eigen "$work" "$inputs")"
                "-DZLIB=$(python3 "$here/prepare.py" zlib "$work" "$inputs")")
      fi
      emcmake cmake -S "$here" -B "$build" -G Ninja -DCMAKE_BUILD_TYPE=Release \
        -DENGINE="$engine" -DSOURCE="$src" -DMULTI="$multi" -DOUTPUT_NAME="$name" -DOUTPUT_DIR="$out/$engine" "${flags[@]}"
      cmake --build "$build" --parallel "$jobs"
    fi
    if [[ $mode = mt ]]; then python3 "$here/pthread-glue.py" "$out/$engine/$name.js"; fi
  done
  python3 "$here/bundle-inputs.py" "$engine" "$src" "$inputs" "$out/$engine"
done

