cmake_minimum_required(VERSION 3.20)
project(site_engine LANGUAGES C CXX)
if(NOT EMSCRIPTEN)
  message(FATAL_ERROR "Use emcmake cmake with Emscripten 7.0.1")
endif()
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
add_compile_options(-msimd128 -msse -msse2 -msse3 -mssse3 -msse4.1)
if(MULTI)
  add_compile_options(-pthread)
  add_link_options(-pthread "-sPTHREAD_POOL_SIZE=(Module['poolSize']||4)" -sPTHREAD_POOL_SIZE_STRICT=2)
endif()
add_link_options(-sMODULARIZE -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1
  -sINITIAL_MEMORY=134217728 -sMAXIMUM_MEMORY=2147483648 -sSTACK_SIZE=8388608
  -sFILESYSTEM=1 -sFORCE_FILESYSTEM=1)
if(ENGINE STREQUAL "katago")
  set(cpp "${SOURCE}/cpp")
  file(GLOB core "${cpp}/core/*.cpp" "${cpp}/game/*.cpp" "${cpp}/search/*.cpp")
  list(FILTER core EXCLUDE REGEX "/(threadtest|asyncbot|test|mainargs)\\.cpp$")
  set(kata dataio/sgf dataio/loadmodel dataio/homedata dataio/files neuralnet/nninputs
    neuralnet/sgfmetadata neuralnet/modelversion neuralnet/nneval neuralnet/desc neuralnet/eigenbackend
    neuralnet/debugprint program/setup program/playutils)
  list(TRANSFORM kata PREPEND "${cpp}/")
  list(TRANSFORM kata APPEND ".cpp")
  set(z adler32 compress crc32 deflate gzclose gzlib gzread gzwrite infback inffast inflate inftrees trees uncompr zutil)
  list(TRANSFORM z PREPEND "${ZLIB}/")
  list(TRANSFORM z APPEND ".c")
  add_executable(engine ${core} ${kata} ${z} "${cpp}/wasm/kgapi.cpp")
  target_include_directories(engine PRIVATE "${EIGEN}" "${ZLIB}" "${cpp}/external"
    "${cpp}/external/filesystem-1.5.8/include" "${CMAKE_CURRENT_LIST_DIR}/../../scripts/gomoku-bench/ref-katago-wasm/compat")
  target_compile_definitions(engine PRIVATE USE_EIGEN_BACKEND BYTE_ORDER=1234 HAVE_UNISTD_H)
  target_compile_options(engine PRIVATE -fexceptions
    "-ffile-prefix-map=${SOURCE}=KataGo" "-ffile-prefix-map=${EIGEN}=Eigen" "-ffile-prefix-map=${ZLIB}=zlib")
  if(NOT MULTI)
    target_compile_definitions(engine PRIVATE KATAGO_SINGLE_THREAD)
  endif()
  target_link_options(engine PRIVATE -fexceptions -sEXPORT_NAME=KataGoModule
    -sEXPORTED_RUNTIME_METHODS=ccall,cwrap,FS,UTF8ToString -sDEFAULT_PTHREAD_STACK_SIZE=2097152
    -sEXPORTED_FUNCTIONS=_kg_init,_kg_query,_kg_last_error,_kg_threads,_malloc,_free)
else()
  file(GLOB_RECURSE fish "${SOURCE}/src/*.cpp")
  list(FILTER fish EXCLUDE REGEX "/(universal|emscripten)/")
  add_executable(engine ${fish})
  target_compile_definitions(engine PRIVATE IS_64BIT NO_PREFETCH USE_POPCNT USE_SSE2 USE_SSSE3 USE_SSE41 NNUE_EMBEDDING_OFF)
  if(NOT MULTI)
    target_compile_definitions(engine PRIVATE SINGLE_THREAD)
  endif()
  target_compile_options(engine PRIVATE -fno-exceptions -funroll-loops)
  target_link_options(engine PRIVATE -sEXPORT_NAME=FishEngine -sASYNCIFY=1
    "-sASYNCIFY_IMPORTS=emscripten_utils_getline_impl" -sASYNCIFY_IGNORE_INDIRECT=1
    --pre-js "${SOURCE}/src/emscripten/preamble.js" -sEXPORTED_RUNTIME_METHODS=FS,HEAPU8
    -sDEFAULT_PTHREAD_STACK_SIZE=8388608)
endif()
set_target_properties(engine PROPERTIES OUTPUT_NAME "${OUTPUT_NAME}" RUNTIME_OUTPUT_DIRECTORY "${OUTPUT_DIR}")

