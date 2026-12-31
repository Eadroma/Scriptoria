"""Vérifie les versions des deux environnements et isole les notes du tag."""

import json
import os
import re
import tomllib
from pathlib import Path

package = json.loads(Path("package.json").read_text())
version = package["version"]
if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:-[a-zA-Z0-9.-]+)?", version):
    raise SystemExit(f"Version inattendue dans package.json ({version})")

lock = json.loads(Path("package-lock.json").read_text())
cargo = tomllib.loads(Path("src-tauri/Cargo.toml").read_text())["package"]
crates = tomllib.loads(Path("src-tauri/Cargo.lock").read_text())["package"]
versions = {
    "package-lock.json": lock["version"],
    "package-lock.json (racine)": lock["packages"][""]["version"],
    "Cargo.toml": cargo["version"],
    "Cargo.lock": next(p["version"] for p in crates if p["name"] == cargo["name"]),
    "tauri.conf.json": json.loads(Path("src-tauri/tauri.conf.json").read_text())["version"],
}
for source, value in versions.items():
    if version != value:
        raise SystemExit(f"{source} indique {value}, version attendue {version}")

if os.getenv("GITHUB_REF_TYPE") == "tag":
    if os.environ["GITHUB_REF_NAME"] != f"v{version}":
        raise SystemExit(f"Tag attendu v{version}")
    sections = re.split(r"^## ", Path("CHANGELOG.md").read_text(), flags=re.MULTILINE)
    entries = [s for s in sections if s.startswith(f"[{version}]")]
    if len(entries) != 1 or not entries[0].partition("\n")[2].strip():
        raise SystemExit(f"Section absente, vide ou dupliquée pour [{version}]")
    notes = entries[0].partition("\n")[2].strip()
    (Path(os.environ["RUNNER_TEMP"]) / "release.md").write_text(notes + "\n")

print(f"Scriptoria {version}")
