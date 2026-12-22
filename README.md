# SkyDive Linux — Tauri desktop agent + Python sidecar

![Tauri](https://img.shields.io/badge/Rust-Tauri%202-DEA584) ![TypeScript](https://img.shields.io/badge/React%20%2B%20Vite-TypeScript-3178C6) ![Python](https://img.shields.io/badge/Python-sidecar-3776AB)

SkyDive Linux is a Tauri 2 desktop agent app (Rust core + React/TypeScript frontend) for chat, live system activity, files, and PC control, backed by an isolated Python sidecar service (FastAPI/WebSocket) that performs screen capture, terminal, browser, speech-to-text, and package actions under a 3-level permission model.

## Who it is for

Linux desktop users who want a local agent shell with explicit permission levels (Normal / Advanced / Administrator) — and a mobile (Android/iOS) build path documented in `docs/mobile.md`.

## Features (grounded in `src-tauri/`, `frontend/`, `sidecar/`)

- **Chat UI** (`frontend/src/components/ChatPanel.tsx`, `LiveActivityPanel.tsx`, `FilesPanel.tsx`, `PCControlPanel.tsx`, `SettingsPanel.tsx`, `DynamicIsland.tsx`): multi-panel workspace; `App.tsx` holds permission-level state (levels 1–3), screenshot capture state, and sidecar-connection status.
- **Rust core** (`src-tauri/src/`): commands in `commands.rs`, permission handling in `permission.rs`, settings persistence in `settings.rs`, an isolated agent in `isolated_agent.rs`, and a WebSocket client in `sidecar_ws.rs` connecting to `ws://127.0.0.1:8765/ws`. A second, always-on-top transparent "Dynamic Island" window is defined in `tauri.conf.json`.
- **Python sidecar** (`sidecar/main.py`, FastAPI on `127.0.0.1:8765`): modules for vision/screen capture (Wayland `grim` → JPEG, with a Turkish error message when unavailable), executor, terminal, browser, STT (faster-whisper), and package manager. Executor/package manager start in dry-run mode and are toggled by the Rust core.
- **Systemd user service**: `deploy/skydive-sidecar.service` (template with `__REPO_DIR__`/`__VENV_DIR__` placeholders) installed by `scripts/install-sidecar.sh`.
- **Mobile builds** (`docs/mobile.md`): Android APK via `cargo tauri android build --apk --debug` (JDK 17+, Android SDK/NDK, Rust Android targets) and an unsigned iOS IPA via the GitHub Actions macOS workflow `.github/workflows/ios-unsigned.yml` (manual `workflow_dispatch` or `v*` tag) for sideloading — not App Store-ready.
- **Tests**: Rust tests in `src-tauri/tests/` (security, permission level, e2e-flow smoke) and Python tests in `tests/` (executor dry-run, screen diff, isolated socket).

## Install / run

Frontend (scripts from `frontend/package.json`; Vite dev server is fixed to port 1420):

```bash
cd frontend
npm install
npm run dev      # vite (http://localhost:1420)
npm run build    # tsc && vite build
npm test         # vitest run
```

Desktop app (beforeDev/beforeBuild hooks run the frontend scripts above):

```bash
cargo tauri dev
cargo tauri build   # bundles deb + rpm per tauri.conf.json
```

Python sidecar (from `scripts/install-sidecar.sh` / `sidecar/requirements.txt`):

```bash
./scripts/install-sidecar.sh   # creates ~/.local/share/skydive-linux/venv,
                               # installs sidecar/requirements.txt, enables the systemd user unit
curl -s http://127.0.0.1:8765/health
```

Mobile (see [`docs/mobile.md`](docs/mobile.md) for full prerequisites):

```bash
rustup target add aarch64-linux-android armv7-linux-androideabi
cargo tauri android init
CARGO_BUILD_JOBS=2 cargo tauri android build --apk --debug
```

## Project structure

```
skydive-linux/
├── Cargo.toml            # workspace (member: src-tauri)
├── src-tauri/            # Rust/Tauri core v0.2.0 (commands, permissions, settings, sidecar WS)
├── frontend/             # React + Vite + Tailwind UI (Chat/LiveActivity/Files/PCControl/Settings)
├── sidecar/              # Python FastAPI sidecar (vision, executor, terminal, browser, stt, packages)
├── scripts/install-sidecar.sh
├── deploy/skydive-sidecar.service
├── docs/mobile.md        # Android APK + unsigned iOS IPA instructions
└── tests/                # Python sidecar tests
```

Note: `src-tauri/gen/android/` and `target/` build artifacts in the working tree are generated output, not source.

## Possible next steps

- The desktop bundle targets are deb/rpm only (`tauri.conf.json`); an AppImage target is stubbed empty there — decide whether to enable it.
- Signed/release mobile builds are out of scope per `docs/mobile.md` (debug APK / unsigned IPA only).

## License

No license file (`LICENSE`) exists in this repository.
# trigger
