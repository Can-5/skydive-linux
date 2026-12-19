"""Package installation: DNF, Flatpak/Flathub, RPM, GitHub releases.

All methods default to dry_run mode. Real system mutations require level-2
or level-3 permission from the caller (checked by Rust core / Polkit).
"""

from __future__ import annotations

import logging
import os
import shutil
import subprocess
from dataclasses import dataclass
from typing import Any

logger = logging.getLogger(__name__)


@dataclass
class InstallResult:
    """Result of a package installation attempt."""

    ok: bool
    method: str
    package: str
    detail: str
    error: str | None = None


class PackageManager:
    """Installs software via DNF, Flatpak, RPM, or GitHub release."""

    def __init__(self, dry_run: bool = True) -> None:
        self.dry_run = dry_run
        self._history: list[InstallResult] = []

    def _record(self, result: InstallResult) -> InstallResult:
        self._history.append(result)
        return result

    def install_dnf(self, package: str) -> InstallResult:
        """Install a package via DNF (requires sudo / level 3)."""
        result = InstallResult(False, "dnf", package, "")
        if self.dry_run:
            result.ok = True
            result.detail = f"dry-run: would dnf install {package}"
            return self._record(result)
        if shutil.which("dnf") is None:
            result.error = "dnf not found"
            return self._record(result)
        try:
            proc = subprocess.run(
                ["sudo", "dnf", "install", "-y", package],
                capture_output=True,
                text=True,
                timeout=300,
            )
            if proc.returncode == 0:
                result.ok = True
                result.detail = f"installed {package} via dnf"
            else:
                result.error = proc.stderr.strip() or f"dnf exit code {proc.returncode}"
        except subprocess.TimeoutExpired:
            result.error = "dnf install timed out"
        except Exception as exc:  # noqa: BLE001
            result.error = str(exc)
        return self._record(result)

    def install_flatpak(self, package: str, remote: str = "flathub") -> InstallResult:
        """Install a Flatpak from Flathub (level 2)."""
        result = InstallResult(False, "flatpak", package, "")
        if self.dry_run:
            result.ok = True
            result.detail = f"dry-run: would flatpak install {remote} {package}"
            return self._record(result)
        if shutil.which("flatpak") is None:
            result.error = "flatpak not found"
            return self._record(result)
        try:
            proc = subprocess.run(
                ["flatpak", "install", "-y", remote, package],
                capture_output=True,
                text=True,
                timeout=300,
            )
            if proc.returncode == 0:
                result.ok = True
                result.detail = f"installed {package} via flatpak"
            else:
                result.error = proc.stderr.strip() or f"flatpak exit code {proc.returncode}"
        except subprocess.TimeoutExpired:
            result.error = "flatpak install timed out"
        except Exception as exc:  # noqa: BLE001
            result.error = str(exc)
        return self._record(result)

    def install_rpm(self, rpm_path: str) -> InstallResult:
        """Install a local RPM file via dnf localinstall (level 3)."""
        result = InstallResult(False, "rpm", rpm_path, "")
        if self.dry_run:
            result.ok = True
            result.detail = f"dry-run: would dnf localinstall {rpm_path}"
            return self._record(result)
        if not os.path.exists(rpm_path):
            result.error = f"rpm file not found: {rpm_path}"
            return self._record(result)
        if shutil.which("dnf") is None:
            result.error = "dnf not found"
            return self._record(result)
        try:
            proc = subprocess.run(
                ["sudo", "dnf", "install", "-y", rpm_path],
                capture_output=True,
                text=True,
                timeout=300,
            )
            if proc.returncode == 0:
                result.ok = True
                result.detail = f"installed {rpm_path} via dnf localinstall"
            else:
                result.error = proc.stderr.strip() or f"dnf exit code {proc.returncode}"
        except subprocess.TimeoutExpired:
            result.error = "rpm install timed out"
        except Exception as exc:  # noqa: BLE001
            result.error = str(exc)
        return self._record(result)

    def clone_github(self, repo_url: str, dest: str | None = None) -> InstallResult:
        """Clone a GitHub repository (level 1, read-only)."""
        result = InstallResult(False, "git", repo_url, "")
        dest = dest or os.path.expanduser("~")
        if self.dry_run:
            result.ok = True
            result.detail = f"dry-run: would git clone {repo_url} to {dest}"
            return self._record(result)
        if shutil.which("git") is None:
            result.error = "git not found"
            return self._record(result)
        try:
            proc = subprocess.run(
                ["git", "clone", repo_url, dest],
                capture_output=True,
                text=True,
                timeout=120,
            )
            if proc.returncode == 0:
                result.ok = True
                result.detail = f"cloned {repo_url}"
            else:
                result.error = proc.stderr.strip() or f"git exit code {proc.returncode}"
        except subprocess.TimeoutExpired:
            result.error = "git clone timed out"
        except Exception as exc:  # noqa: BLE001
            result.error = str(exc)
        return self._record(result)

    def history(self) -> list[InstallResult]:
        """Return the installation history."""
        return list(self._history)
