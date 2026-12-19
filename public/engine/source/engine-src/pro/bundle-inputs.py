"""Collect the original weights, corresponding source archives and licenses beside the builds."""
from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile

here = Path(__file__).resolve().parent
web = here.parent.parent
engine = sys.argv[1]
source, inputs, out = map(Path, sys.argv[2:])
locks = json.loads((here / "networks.json").read_text())[engine]
out.mkdir(parents=True, exist_ok=True)
for name, pin in locks.items():
    src = inputs / name
    if not src.exists():
        with tempfile.TemporaryDirectory(dir=inputs) as tmp:
            download = Path(tmp) / name
            subprocess.run(["curl", "--fail", "--location", "--retry", "5", "-o", download, pin["url"]], check=True)
            with download.open("rb") as stream:
                if hashlib.file_digest(stream, "sha256").hexdigest() != pin["sha256"]:
                    sys.exit("Downloaded network has changed: " + name)
            download.rename(src)
    with src.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != pin["sha256"]:
            sys.exit("Desktop network hash mismatch: " + name)
    shutil.copyfile(src, out / name)

notices = out / "licenses"
notices.mkdir(exist_ok=True)
downloads = out / "source/downloads"
downloads.mkdir(parents=True, exist_ok=True)
if engine != "katago":
    shutil.copyfile(source / "Copying.txt", notices / "GPL-3.0.txt")
    shutil.copyfile(source / "AUTHORS", notices / "AUTHORS.txt")
    shutil.copyfile(inputs / (engine + ".tar.gz"), downloads / (engine + ".tar.gz"))
if engine == "pikafish":
    shutil.copyfile(web / "desktop/licenses/Pikafish-NNUE-License.md", notices / "Pikafish-NNUE-License.md")
    shutil.copyfile(here / "licenses/Zstandard-BSD.txt", notices / "Zstandard-BSD.txt")
if engine == "stockfish":
    shutil.copyfile(source / "README.md", notices / "Stockfish-README.md")
if engine == "rapfi":
    for dependency in ["cpptoml", "cxxopts", "lz4"]:
        shutil.copyfile(source / "Rapfi/external" / dependency / "LICENSE", notices / (dependency + "-LICENSE.txt"))
    simde = (source / "Rapfi/external/simde/include/simde/simde-common.h").read_text()
    (notices / "SIMDe-LICENSE.txt").write_text(simde.split("*/", 1)[0] + "*/\n")
    shutil.copyfile(web / "desktop/licenses/Rapfi-networks-CC0.txt", notices / "Rapfi-networks-CC0.txt")
    shutil.copyfile(web / "desktop/engine-config/rapfi-config.toml", out / "config.data")
if engine == "katago":
    shutil.copyfile(source / "LICENSE", notices / "KataGo-LICENSE.txt")
    shutil.copyfile(here / "licenses/KataGo-Network.txt", notices / "KataGo-Network.txt")
    shutil.copyfile(source / "cpp/external/filesystem-1.5.8/LICENSE", notices / "filesystem-LICENSE.txt")
    json_header = (source / "cpp/external/nlohmann_json/json.hpp").read_text()
    (notices / "JSON-for-Modern-CPP-LICENSE.txt").write_text(json_header.split("*/", 1)[0] + "*/\n")
    for package, license_file in [("eigen", "COPYING.MPL2"), ("zlib", "LICENSE")]:
        dep = Path(subprocess.check_output([sys.executable, here / "prepare.py", package, source.parent.parent, inputs], text=True).strip())
        shutil.copyfile(dep / license_file, notices / (package + "-LICENSE.txt"))
        shutil.copyfile(inputs / (package + ".tar.gz"), downloads / (package + ".tar.gz"))

