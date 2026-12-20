# SkyDive Linux v0.2.0 Maksimum Özellik Paketi Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** SkyDive'a sohbet geçmişi/akış/markdown/sesli giriş/sistem izleme/dosya gezgini/zengin ayarlar eklemek, 0.2.0 deb+rpm derlemek ve Android APK denemek.

**Architecture:** Rust çekirdek (settings parametreleri, SSE akış parçalayıcı, `get_system_stats`, `list_directory`, `transcribe_audio`) + React frontend (api.ts sözleşme güncellemesi, Markdown bileşeni, ChatPanel/App genişletmeleri, FilesPanel) + repo içi sidecar kurulum scriptleri ve mobil doküman. Yeni bağımlılık yok.

**Tech Stack:** Tauri 2, React 18, TypeScript, Tailwind CSS (postcss), reqwest (SSE stream), Python sidecar (STT köprüsü)

**Spec:** `docs/superpowers/specs/2026-12-20-skydive-linux-v020-design.md`

## Global Constraints

- RAM: tüm cargo işlerinde `CARGO_BUILD_JOBS=2`, aynı anda tek ağır iş.
- sudo şifresi yok: paketler `/home/ilkaycan/İndirilenler/`'e kopyalanır, kurulum komutu kullanıcıya verilir.
- Yeni npm/cargo bağımlılığı eklenmez.
- AppImage yok; bundle targets `["deb", "rpm"]` kalır, sürüm 0.2.0.
- Sır (API anahtarı) frontend'e asla tam dönmez; yalnızca maskeli hint.

## Review Focus

- Eski settings.json (yeni alanlar yok) yüklenince varsayılan temperature/max_tokens/system_prompt ile açılmalı, anahtar kaybolmamalı.
- SSE akışı yarıda kesilirse / hatalı JSON satırı gelirse delta yutulmadan son mesaj yine tam dönmeli.
- `list_directory` ev dizini dışına çıkışı reddetmeli (`..`, mutlak yollar).
- Sistem istatistikleri /proc bulunamazsa sayısal olmayan güvenli "—" değerleri dönmeli, komut patlamamalı.
- Sesli giriş sidecar yokken frontend'i kilitlememeli; hata toast'ı çıkıp composer boş kalmalı.

---

### Task 1: Rust settings — temperature/max_tokens/system_prompt

**Files:**
- Modify: `src-tauri/src/settings.rs`
- Modify: `src-tauri/src/commands.rs` (model_chat gövdesi + Save/View struct alanları)
- Test: `src-tauri/src/settings.rs` birim testleri

**Interfaces:**
- Consumes: mevcut `AppSettings { base_url, model, api_key }`, `ModelSettingsView`, `SaveModelSettingsRequest`
- Produces: `temperature: f64` (default 0.7), `max_tokens: u32` (default 1024), `system_prompt: String` (default mevcut Türkçe prompt); view/save alanları aynı isimlerle snake_case JSON

- [ ] Step 1: Eski JSON (yeni alanlarsız) deserialize testini yaz: varsayılanlar gelir, api_key korunur.
- [ ] Step 2: `CARGO_BUILD_JOBS=2 cargo test -p skydive-core settings` → FAIL (alanlar yok).
- [ ] Step 3: `#[serde(default)]` alanları + `apply` genişletmesi + model_chat gövdesine temperature/max_tokens/system_prompt ekle.
- [ ] Step 4: Test PASS; `cargo test` tamamı yeşil.
- [ ] Step 5: Commit (bu planın sonunda toplu commit yeterli; ara commit opsiyonel).

### Task 2: Rust SSE akışı + send_message token olayları

**Files:**
- Modify: `src-tauri/src/commands.rs`
- Test: `src-tauri/src/commands.rs` birim testleri (saf parçalayıcı)

**Interfaces:**
- Consumes: `model_chat` gövde kurulumu (Task 1), Tauri `AppHandle::emit`
- Produces: `parse_sse_delta(line: &str) -> Option<String>` (`data: [DONE]` → None, hatalı JSON → None); `send_message` model yolunda stream okurken `model-token` olayı emit eder, dönüş hâlâ tam metindir

- [ ] Step 1: `parse_sse_delta` testleri: normal delta, `[DONE]`, bozuk JSON, boş satır.
- [ ] Step 2: Test FAIL.
- [ ] Step 3: `POST /chat/completions` `stream:true`, `bytes_stream` satır satır oku, delta emit et, ham metni biriktir. HTTP hatasında mevcut Türkçe hata yolu korunur.
- [ ] Step 4: Test PASS.

### Task 3: Rust sistem istatistikleri + dosya listeleme + sesli giriş köprüsü

**Files:**
- Modify: `src-tauri/src/commands.rs`, `src-tauri/src/main.rs` (handler kaydı)
- Test: `src-tauri/src/commands.rs` birim testleri

**Interfaces:**
- Produces: `get_system_stats() -> SystemStats { ram_used_gb, ram_total_gb, ram_pct, cpu_pct, cpu_temp_c: Option<f64>, gpu_temp_c: Option<f64>, uptime_s }`; `list_directory(path: Option<String>) -> Result<Vec<DirEntryView>, String>` (`DirEntryView { name, path, is_dir, size }`, ev dışı reddedilir); `transcribe_audio(audio_base64: String, mime: String) -> Result<String, String>` sidecar `stt.transcribe` mesajına köprü

- [ ] Step 1: `sidecar/main.py` içindeki gerçek stt mesaj formatını oku ve köprüyü ona uydur.
- [ ] Step 2: Testler: ev dışı yol reddi (`is_within_home` saf fonksiyonu), `/` kökü reddi, meminfo satır ayrıştırıcı örnek girdide doğru.
- [ ] Step 3: Test FAIL → uygula → PASS. `main.rs` generate_handler'a üç komutu ekle.

### Task 4: Frontend api.ts sözleşmesi

**Files:**
- Modify: `frontend/src/lib/api.ts`

**Interfaces:**
- Produces: `ModelSettings` + `temperature/max_tokens/system_prompt`; `getSystemStats()`, `listDirectory(path?)`, `transcribeAudio(base64, mime)`, `onModelToken(cb)` (model-token dinleyicisi)

- [ ] Step 1: Tipleri ve invoke sarmalayıcıları ekle (Rust argüman isimleriyle birebir).
- [ ] Step 2: `npx tsc --noEmit` 0 hata (henüz çağıran yok — kullanılmayan export uyarısı olursa tsconfig'e bak, gerekirse geçici kullan).

### Task 5: Markdown + ChatPanel (geçmiş, hızlı işlemler, ses, aksiyonlar)

**Files:**
- Create: `frontend/src/components/Markdown.tsx`
- Modify: `frontend/src/components/ChatPanel.tsx`, `frontend/src/index.css` (gerekirse)

**Interfaces:**
- Consumes: api.ts `sendMessage`, `transcribeAudio`, `onModelToken`; `captureScreen` App'ten prop event
- Produces: çoklu sohbet (localStorage `skydive.conversations.v1`), markdown render + kod kopyala, mesaj kopyala/yenile, .md dışa aktar, hızlı işlem çubuğu, mikrofon kaydı→metin

- [ ] Step 1: Markdown.tsx: önce HTML kaçışı, sonra kod çiti (kopyala butonlu), satır içi kod, **kalın**, *italik*, #, liste, güvenli link.
- [ ] Step 2: ChatPanel: konuşma listesi başlığı (Yeni/Geçmiş/Sil), kayıt yükle/kaydet, akış sırasında canlı token ekleme, composer mikrofon toggle (MediaRecorder, hata toast'ı için `onNotify` prop).
- [ ] Step 3: `npx tsc --noEmit` PASS; vite preview'de görsel kontrol.

### Task 6: App (kısayollar, toast, galeri, yardım, sidecar rehberi, dosyalar) + FilesPanel + sistem kartı

**Files:**
- Create: `frontend/src/components/FilesPanel.tsx`
- Modify: `frontend/src/App.tsx`, `frontend/src/components/LiveActivityPanel.tsx`, `frontend/src/components/icons.tsx`

**Interfaces:**
- Consumes: api.ts `getSystemStats`, `listDirectory`, `captureScreen`
- Produces: Ctrl+K/,/Alt+S/Shift+N kısayolları, `?` yardım modalı, toast yığını, yakalama galerisi (LiveActivity şeridi + görüntüleyici), FilesPanel (klasör gez, dosyayı composer'a ekle), Sistem kartı (5 sn polling, hata→"—"), sidecar kurulum rehberi modalı (kopyalanabilir komutlar)

- [ ] Step 1: icons.tsx'e gerekli ikonları ekle (Mic, Folder, Download, Copy, Refresh, Trash, Help, X, Zap).
- [ ] Step 2: FilesPanel + App entegrasyonu; LiveActivity sistem kartı + galeri şeridi (App `captures` state'i prop geçer).
- [ ] Step 3: tsc PASS; preview görsel kontrol (dar/geniş).

### Task 7: Ayarlar genişletme (sağlayıcılar + parametreler)

**Files:**
- Modify: `frontend/src/components/SettingsPanel.tsx`

**Interfaces:**
- Consumes: Task 4 `saveModelSettings` yeni alanları
- Produces: Groq/OpenRouter/DeepSeek/Mistral/LM Studio presetleri; temperature slider (0–2), max_tokens sayı, sistem istemi textarea — kayıt ve yüklemede birebir

- [ ] Step 1: Preset ve alanları ekle; mevcut test-bağlantı akışı aynen çalışır.
- [ ] Step 2: tsc PASS; preview'de ayarlar modalı görsel kontrol.

### Task 8: Sidecar kurulum dosyaları + mobil doküman

**Files:**
- Create: `scripts/install-sidecar.sh`, `deploy/skydive-sidecar.service`, `docs/mobile.md`

**Interfaces:**
- Produces: venv kurulum scripti (~/.local/share/skydive-linux/venv), systemd user unit şablonu, Android (SDK kurulumu + `cargo tauri android build`) ve iOS'in neden bu makinede derlenemediği + Mac adımları

- [ ] Step 1: script/unit/docs yaz; script çalıştırılmaz (sadece hazırlanır).
- [ ] Step 2: `bash -n scripts/install-sidecar.sh` OK.

### Task 9: Sürüm 0.2.0 + Linux derleme

**Files:**
- Modify: `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `frontend/package.json`, `frontend/src/App.tsx` (APP_VERSION)

- [ ] Step 1: Dört yerde 0.2.0.
- [ ] Step 2: `npx tsc --noEmit` + `CARGO_BUILD_JOBS=2 cargo test` yeşil.
- [ ] Step 3: `CARGO_BUILD_JOBS=2 cargo tauri build` → deb+rpm bundles doğrula.
- [ ] Step 4: Paketleri İndirilenler'e kopyala (noktalı isimler); `timeout 8` launch testi exit 124.

### Task 10: APK denemesi + commit/release

**Files:**
- Create: `src-tauri/gen/android/` (tauri üretir)
- Git: skydive-linux repo içinde ilgili dosyalar

- [ ] Step 1: Ortamı yokla: `java -version`, `$ANDROID_HOME`, disk `df -h`. JDK yoksa Temurin portable JRE/JDK indir (/tmp/opencode), SDK komut satırı araçlarını indir + platform/build-tools/NDK kur (lisansları kabul et).
- [ ] Step 2: `cargo tauri android init`; `CARGO_BUILD_JOBS=2 cargo tauri android build --apk --debug` dene (desteklenmezse flagsiz dene). APK'yı İndirilenler'e kopyala.
- [ ] Step 2b: IPA (imzasız/sideload): `.github/workflows/ios-unsigned.yml` ekle — macos runner, Node + Rust aarch64-apple-ios, `npm ci` (frontend), imzasız xcconfig env, `tauri ios init`, `tauri ios build --ci --export-method debugging || true`, xcarchive'den `.app` bulup Payload zip → `SkyDive-unsigned.ipa`, upload-artifact; tag'de release asset. `gh workflow run` ile tetikle, run bitince artifact'ı `gh run download` ile alıp İndirilenler'e kopyala.
- [ ] Step 3: `git add` skydive dosyaları (gen/android dahil mi repo politikasına bak; target/node_modules yok), commit, push master.
- [ ] Step 4: `gh release create v0.2.0` deb+rpm (+ APK üretildiyse); asset listesini doğrula.
- [ ] Step 5: Kullanıcıya Türkçe özet: yeni özellikler, kurulum komutu, APK durumu, IPA açıklaması, sidecar notu.
