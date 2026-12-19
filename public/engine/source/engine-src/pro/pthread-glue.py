"""Emscripten loads pthread workers from the verified engine glue's blob URL."""
import sys
from pathlib import Path

path = Path(sys.argv[1])
text = path.read_text()
old = "var pthreadMainJs=_scriptName"
new = 'var pthreadMainJs=Module["pthreadMainJs"]||_scriptName'
if new not in text:
    if text.count(old) != 1:
        raise SystemExit(f"Unrecognized Emscripten pthread loader in {path}")
    path.write_text(text.replace(old, new))

