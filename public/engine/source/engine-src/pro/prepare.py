"""Prepare a hash-locked upstream tree. Build directories are keyed by source and patches."""
from pathlib import Path
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile

here = Path(__file__).resolve().parent
engine, work, inputs = sys.argv[1:]
pin = json.loads((here / "sources.json").read_text())[engine]
archive = Path(inputs) / (engine + ".tar.gz")
if not archive.is_file():
    with tempfile.NamedTemporaryFile(dir=inputs) as tmp:
        subprocess.run(["curl", "--fail", "--location", "--retry", "5", "--output", tmp.name, pin["url"]], check=True)
        if hashlib.file_digest(tmp, "sha256").hexdigest() != pin["sha256"]:
            sys.exit("Upstream archive hash mismatch: " + engine)
        shutil.copyfile(tmp.name, archive)
with archive.open("rb") as f:
    if hashlib.file_digest(f, "sha256").hexdigest() != pin["sha256"]:
        sys.exit("Archive hash mismatch: " + str(archive))

patches = []
if engine in {"stockfish", "pikafish"}:
    patches = [(here.parent / "chess/stockfish18-lite.patch", ["--include=src/emscripten/*"]), (here / (engine + ".patch"), [])]
elif engine == "rapfi":
    patches = [(here.parent / "gomoku/rapfi-wasm.patch", [])]
elif engine in {"katago", "eigen"}:
    patches = [(here / (engine + ".patch"), [])]

key = hashlib.sha256(pin["sha256"].encode())
for path, args in patches:
    key.update(path.read_bytes())
if engine == "katago":
    key.update((here / "katago-api.cpp").read_bytes())
parent = Path(work) / "sources"
parent.mkdir(parents=True, exist_ok=True)
source = parent / (engine + "-" + key.hexdigest()[:16])
if not source.is_dir():
    with tempfile.TemporaryDirectory(dir=parent) as d:
        stage = Path(d) / "source"
        stage.mkdir()
        subprocess.run(["tar", "-xf", archive, "--strip-components=1", "-C", stage], check=True)
        for path, args in patches:
            subprocess.run(["git", "apply", "--no-index", "--whitespace=nowarn", *args, str(path)], cwd=stage,
                           env={**os.environ, "GIT_CEILING_DIRECTORIES": str(stage.parent)}, check=True)
        if engine == "katago":
            (stage / "cpp/wasm").mkdir(exist_ok=True)
            shutil.copyfile(here / "katago-api.cpp", stage / "cpp/wasm/kgapi.cpp")
        stage.rename(source)
print(source)

