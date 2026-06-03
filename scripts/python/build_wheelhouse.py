#!/usr/bin/env python3
from __future__ import annotations

import platform
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

WHEELHOUSE_STAMP = ".wheelhouse-manifest.json"


def runtime_platform_dir() -> str:
    if platform.system() != "Darwin" or platform.machine() != "arm64":
        raise RuntimeError(
            f"Wheelhouse builds are supported only on Apple silicon Macs, got {platform.system()} {platform.machine()}"
        )
    return "darwin-arm64"

def sha256(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def wheelhouse_matches(wheelhouse: Path, fingerprint: str) -> bool:
    try:
        manifest = json.loads((wheelhouse / WHEELHOUSE_STAMP).read_text())
        expected_wheels = {
            wheel["name"]: wheel["sha256"]
            for wheel in manifest["wheels"]
        }
        actual_wheels = {
            path.name: file_sha256(path)
            for path in wheelhouse.glob("*.whl")
        }
        return (
            manifest["fingerprint"] == fingerprint
            and bool(expected_wheels)
            and expected_wheels == actual_wheels
        )
    except (FileNotFoundError, KeyError, TypeError, ValueError):
        return False


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pack", choices=["document-rendering", "browser-automation", "media-processing"])
    args = parser.parse_args()
    project_root = Path(__file__).resolve().parents[2]
    requirements = (
        Path(__file__).with_name("capability-packs") / args.pack / "requirements.txt"
        if args.pack
        else Path(__file__).with_name("requirements.txt")
    )
    platform_dir = runtime_platform_dir()
    wheelhouse = (
        project_root / "vendor" / "runtime" / "capability-packs" / args.pack / platform_dir / "wheels"
        if args.pack
        else project_root / "vendor" / "runtime" / "wheels" / platform_dir
    )
    bundled_python = project_root / "vendor" / "runtime" / "python" / platform_dir
    bundled_python /= "bin/python3"
    bundled_python_root = bundled_python.parents[1]
    runtime_stamp = bundled_python_root / ".runtime-manifest-sha256"
    runtime_state = project_root / ".doiy" / "runtime"
    pip_cache = runtime_state / "cache" / "pip"
    temp = runtime_state / "tmp"
    if not bundled_python.is_file():
        raise RuntimeError(f"Bundled Python is missing: {bundled_python}")
    if not runtime_stamp.is_file():
        raise RuntimeError(f"Bundled Python stamp is missing: {runtime_stamp}")
    fingerprint = sha256(requirements.read_bytes() + b"\n" + runtime_stamp.read_bytes())
    if wheelhouse_matches(wheelhouse, fingerprint):
        print(f"Wheelhouse already matches requirements: {wheelhouse}")
        return 0
    wheelhouse.parent.mkdir(parents=True, exist_ok=True)
    next_wheelhouse = Path(tempfile.mkdtemp(prefix=f".{platform_dir}-", dir=wheelhouse.parent))
    pip_cache.mkdir(parents=True, exist_ok=True)
    temp.mkdir(parents=True, exist_ok=True)
    env = {
        **os.environ,
        "PIP_CACHE_DIR": str(pip_cache),
        "PIP_CONFIG_FILE": os.devnull,
        "PIP_DISABLE_PIP_VERSION_CHECK": "1",
        "PIP_NO_INPUT": "1",
        "PYTHONNOUSERSITE": "1",
        "PYTHONHOME": "",
        "PYTHONPATH": "",
        "PYTHONPYCACHEPREFIX": str(runtime_state / "cache" / "pycache"),
        "PYTHONUSERBASE": str(runtime_state / "userbase"),
        "TMPDIR": str(temp),
        "TEMP": str(temp),
        "TMP": str(temp),
        "XDG_CACHE_HOME": str(runtime_state / "cache"),
    }

    try:
        subprocess.run(
            [
                str(bundled_python),
                "-m",
                "pip",
                "download",
                "--only-binary",
                ":all:",
                "--dest",
                str(next_wheelhouse),
                "-r",
                str(requirements),
            ],
            check=True,
            env=env,
        )
        wheels = [
            {"name": path.name, "sha256": file_sha256(path)}
            for path in sorted(next_wheelhouse.glob("*.whl"))
        ]
        if not wheels:
            raise RuntimeError(f"Wheelhouse is empty after pip download: {next_wheelhouse}")
        (next_wheelhouse / WHEELHOUSE_STAMP).write_text(
            json.dumps({"fingerprint": fingerprint, "wheels": wheels}, indent=2) + "\n"
        )
        if wheelhouse.exists():
            shutil.rmtree(wheelhouse)
        next_wheelhouse.rename(wheelhouse)
    finally:
        if next_wheelhouse.exists():
            shutil.rmtree(next_wheelhouse)
    print(f"Wheelhouse ready: {wheelhouse}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
