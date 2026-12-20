# SkyDive Linux v0.2.0 — Maksimum Özellik Paketi Tasarımı

Tarih: 2026-12-20
Durum: Kullanıcı onayı (soru ile C şıkkı + APK denemesi seçildi)

## Intent

SkyDive'ın sohbet + canlı panel çekirdeğini günlük kullanılabilir bir masaüstü
ajanına büyütmek: kalıcı sohbet geçmişi, akışlı model yanıtları, sesli giriş,
sistem izleme, dosya gezgini, zengin ayarlar ve mobil (Android APK) hazırlığı.
Son derlemede Linux deb/rpm + deneyeceğimiz APK çıkar; IPA Linux'ta
derlenemediği için iOS hazırlığı dokümantasyonla sınırlı kalır.

## Yaklaşımlar

- A) Dengeli paket: geçmiş, markdown, kısayollar, galeri, sağlayıcılar.
  (Reddedildi: kullanıcı "baya" özellik istedi.)
- B) Sadece sohbet: akış + markdown + geçmiş. (Reddedildi: çok dar.)
- C) Maksimum paket: A + sesli giriş + sidecar servis kurulumu + sistem
  izleme + dosya gezgini. **Seçildi** (kullanıcı tercihi).

## Özellikler (kapsam)

### Sohbet
1. Çoklu sohbet geçmişi (localStorage): yeni sohbet, listeden geçiş, silme,
   mesajlar kalıcı. Başlık = ilk kullanıcı mesajı.
2. Markdown-lite render: kod blokları (kopyala butonlu), satır içi kod,
   kalın/italik, başlık, liste, güvenli bağlantı. Bağımlılık yok.
3. Akışlı yanıt: Rust SSE parçalayıcı + Tauri `model-token` olayları;
   frontend yazarken canlı ekler. Model yoksa mevcut sidecar yedeği.
4. Mesaj aksiyonları: kopyala, son yanıtı yenile, sohbeti .md dışa aktar.
5. Composer üstü kalıcı hızlı işlem çubuğu: Ekran, Sistem, İndirilenler,
   Terminaller, Dosyalar.
6. Mikrofon butonu: MediaRecorder → base64 → Rust `transcribe_audio`
   (sidecar STT). Sidecar yoksa anlaşılır hata/toast.

### Panel / Uygulama
7. Sistem izleme kartı (LiveActivity): Rust `get_system_stats`
   (/proc/meminfo, /proc/stat, termal bölgeler, uptime), 5 sn polling.
8. Ekran görüntüsü galerisi: yakalamalar küçük resim şeridi, tıklayla
   büyüt, indir, sil.
9. Toast bildirimleri: yakalama, kayıt, kopyalama, izin istekleri.
10. Klavye kısayolları: Ctrl+K odak, Ctrl+, ayarlar, Ctrl+Alt+S yakala,
    Ctrl+Shift+N yeni sohbet, ? kısayol yardım penceresi.
11. Dosya gezgini penceresi: Rust `list_directory` (yalnızca ev dizini altı),
    klasöre gir, dosyayı composer'a ekle.
12. Sidecar kurulum rehberi: uygulama içi kopyalanabilir komutlar +
    repo içinde `scripts/install-sidecar.sh` ve systemd user unit şablonu.

### Ayarlar / Model
13. Yeni hazır sağlayıcılar: Groq, OpenRouter, DeepSeek, Mistral, LM Studio.
14. Model parametreleri: temperature, max_tokens, sistem istemi — Rust
    settings.json'a `serde(default)` ile geriye uyumlu alanlar; model
    isteğine gerçekten gönderilir.

## Kısıtlar

- RAM hassasiyeti: cargo işleri `CARGO_BUILD_JOBS=2`, tek seferde tek ağır iş.
- sudo şifresi bilinmiyor: paketler İndirilenler'e kopyalanır, kurulum
  komutu kullanıcıya verilir.
- Yeni npm/cargo bağımlılığı yok (markdown kendi kodumuz, SSE kendi
  parçalayıcımız).
- AppImage yok; targets deb+rpm kalır.
- IPA: App Store'a ÇIKILMAZ. GitHub Actions macOS runner'da imzasız
  (`CODE_SIGNING_ALLOWED=NO` xcconfig) derlenir, `.xcarchive` içindeki `.app`
  Payload zip'iyle sideload IPA'sı yapılır ve artifact/release asset olarak
  yayınlanır; IPA'yı kullanıcı kendi cihazına kendisi yükler.
  `.github/workflows/ios-unsigned.yml` ile `workflow_dispatch` + tag tetikli.
- APK: Android SDK/NDK + JDK portable kurulur (`/tmp/opencode/android`),
  `cargo tauri android build` debug APK denenir; olmazsa sebep raporlanır.
  Android'de sidecar/masaüstü aksiyonları yok — model sohbeti çalışır.

## Arayüzler (yeni/değişen)

- Rust komutları: `get_system_stats`, `list_directory`, `transcribe_audio`,
  `send_message` akışlı (event: `model-token`/`model-done`).
- Rust settings: `temperature`, `max_tokens`, `system_prompt` alanları.
- Frontend api.ts: `getSystemStats`, `listDirectory`, `transcribeAudio`,
  genişletilmiş `ModelSettings`.
- Frontend bileşenleri: `Markdown.tsx`, `FilesPanel.tsx`, `HelpModal`
  (App içinde), Toast (App içinde).

## Builder'a kalanlar

- SSE parçalama detayları ve token olaylarının UI'a bağlanma biçimi.
- STT sidecar mesaj formatının sidecar/main.py ile uyumu (okunup doğrulanır).
- APK derleme bayrakları ve SDK kurulum yolu (ortama göre uyarlanır).
