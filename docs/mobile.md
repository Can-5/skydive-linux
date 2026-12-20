# SkyDive Linux — Mobil derlemeler (APK / IPA)

## Android APK

Gerekenler: JDK 17+, Android SDK (cmdline-tools), Rust Android hedefleri.

```bash
# 1) Rust hedefleri
rustup target add aarch64-linux-android armv7-linux-androideabi

# 2) Android projelerini üret (bir kez)
cargo tauri android init

# 3) Ortam değişkenleri (kurulum yerine göre ayarla)
export ANDROID_HOME=$HOME/Android/Sdk
export NDK_HOME=$ANDROID_HOME/ndk/26.1.10909125

# 4) APK derle (debug, imzasız paylaşılabilir)
CARGO_BUILD_JOBS=2 cargo tauri android build --apk --debug
```

Çıktı: `src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk`

Notlar:
- İlk derleme NDK/rust hedeflerini indireceği için uzun sürebilir ve diskte birkaç GB yer ister; RAM'i korumak için `CARGO_BUILD_JOBS=2` kullan.
- Debug APK, telefona USB/¨dosya aktarımı¨ ile kurulabilir; Play Store'a çıkış ayrıca release imzası ister (bu proje kapsam dışı).

## iOS IPA (imzasız, kendi cihazına sideload)

Mac/Xcode gerekir diye bir kural yok: GitHub Actions macOS runner bu işi yapar.

- Depodaki `.github/workflows/ios-unsigned.yml` workflow'u `workflow_dispatch` ile ya da `v*` etiketiyle çalışır.
- Runner üzerinde: Node + Rust (`aarch64-apple-ios`) + `tauri ios init` + imzasız xcconfig (`CODE_SIGNING_ALLOWED=NO`) ile derleme denenir, `Payload/*.app` zip'lenerek `SkyDive-unsigned.ipa` artifact'ı (etiketlendiğinde release asset'i) üretilir.
- Bu IPA imzalı değildir; App Store'a gönderilemez. Kendi iPhone'una AltStore/SideStore/TrollStore benzeri bir sideload aracıyla kendin yüklersin. Kendi Apple kimliğinle yeniden imzalatmak gerekirse cihazda kurulum sırasında yapılır.

Çalıştırmak için:

```bash
gh workflow run ios-unsigned.yml
gh run list --workflow=ios-unsigned.yml
gh run download <run-id> --name SkyDive-unsigned-ipa --dir ~/İndirilenler
```
