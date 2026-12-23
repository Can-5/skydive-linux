import { useEffect, useState } from "react";
import {
  systemPower,
  processList,
  processKill,
  launchApp,
  openFile,
  openVideo,
  inputMouseMove,
  inputMouseClick,
  inputKeyboardType,
  inputKeyboardPress,
  installDnf,
  installFlatpak,
  installRpm,
  cloneGithub,
  getSystemInfo,
  setVolume,
  setBrightness,
  wifiStatus,
  wifiToggle,
  notify,
  systemUpdates,
  wifiNetworks,
  bluetoothStatus,
  bluetoothToggle,
  bluetoothDevices,
  audioSinks,
  audioSources,
  displayResolutions,
  displayOrientations,
  screenLockTimeout,
  setScreenLockTimeout,
  userList,
  firewallStatus,
  firewallToggle,
  serviceList,
  startupApps,
  printerList,
  cacheClean,
  trashEmpty,
  systemLogs,
  mailSend,
  mailList,
  openUrl,
  listDownloads,
  getUptime,
  captureScreen,
  startScreenStream,
  stopScreenStream,
  onScreenFrame,
  type MailMessageItem,
  type DownloadItem,
  type InstallResult,
  type SystemInfo,
} from "../lib/api";
import {
  ActivityIcon,
  PackageIcon,
  PowerIcon,
  PowerOffIcon,
  RestartIcon,
  MonitorIcon,
  CameraIcon,
  KeyboardIcon,
  MouseIcon,
  PlayIcon,
  FileIcon,
  VideoIcon,
  VolumeIcon,
  VolumeMuteIcon,
  BrightnessIcon,
  BatteryIcon,
  DiskIcon,
  NetworkIcon,
  WifiIcon,
  NotificationIcon,
  UpdateIcon,
  SpeakerIcon,
  UserIcon,
  FirewallIcon,
  PrinterIcon,
  AlertIcon,
  CheckIcon,
  XIcon,
  MailIcon,
  LinkIcon,
  DownloadIcon,
  MusicIcon,
  SpotifyIcon,
  YouTubeIcon,
} from "./icons";

type PowerKind = "shutdown" | "reboot" | "sleep" | "lock";

const POWER_LABELS: Record<PowerKind, { label: string; hint: string; icon: React.FC<{ className?: string }>; color: string }> = {
  shutdown: {
    label: "Kapat",
    hint: "Bilgisayarı kapat",
    icon: PowerOffIcon,
    color: "text-red-400",
  },
  reboot: {
    label: "Yeniden Başlat",
    hint: "Sistemi yeniden başlat",
    icon: RestartIcon,
    color: "text-amber-400",
  },
  sleep: {
    label: "Uyku",
    hint: "Sistemi uyku moduna al",
    icon: PowerIcon,
    color: "text-blue-400",
  },
  lock: {
    label: "Ekranı Kilitle",
    hint: "Oturumu kilitle",
    icon: MonitorIcon,
    color: "text-emerald-400",
  },
};

export default function PCControlPanel({ onClose }: { onClose: () => void }) {
  const [pendingPower, setPendingPower] = useState<PowerKind | null>(null);
  const [confirmingPower, setConfirmingPower] = useState(false);
  const [processes, setProcesses] = useState<Array<{ pid: number; name: string; cpu_pct: number; mem_pct: number }>>([]);
  const [loadingProcs, setLoadingProcs] = useState(false);
  const [procError, setProcError] = useState("");
  const [appInput, setAppInput] = useState("");
  const [fileInput, setFileInput] = useState("");
  const [videoInput, setVideoInput] = useState("");
  const [mouseX, setMouseX] = useState("");
  const [mouseY, setMouseY] = useState("");
  const [keyText, setKeyText] = useState("");
  const [keyPress, setKeyPress] = useState("");

  /* Ekran Görüntüsü */
  const [screenImage, setScreenImage] = useState<string | null>(null);
  const [screenLoading, setScreenLoading] = useState(false);
  const [screenError, setScreenError] = useState<string | null>(null);

  /* Canlı Ekran Akışı */
  const [screenStreamActive, setScreenStreamActive] = useState(false);
  const [streamImage, setStreamImage] = useState<string | null>(null);
  const [streamFps, setStreamFps] = useState(0);
  const [lastResult, setLastResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [resultExpires, setResultExpires] = useState(0);

  /* WiFi */
  const [wifiEnabled, setWifiEnabled] = useState(false);
  const [wifiSsid, setWifiSsid] = useState<string | null>(null);
  const [wifiLoading, setWifiLoading] = useState(false);

  /* Bildirim */
  const [notifyTitle, setNotifyTitle] = useState("");
  const [notifyBody, setNotifyBody] = useState("");

  /* Sistem güncelleme */
  const [updatesCount, setUpdatesCount] = useState(0);
  const [updatesLoading, setUpdatesLoading] = useState(false);
  const [updatesLoaded, setUpdatesLoaded] = useState(false);
  const [updatesError, setUpdatesError] = useState("");

  /* Paket yükleme state'i */
  const [dnfInput, setDnfInput] = useState("");
  const [flatpakInput, setFlatpakInput] = useState("");
  const [rpmInput, setRpmInput] = useState("");
  const [githubInput, setGithubInput] = useState("");
  const [installLoading, setInstallLoading] = useState(false);

  /* Sistem bilgisi state'i */
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  const [loadingSysInfo, setLoadingSysInfo] = useState(false);
  const [volume, setVolumeState] = useState(0);
  const [muted, setMuted] = useState(false);
  const [loadingVol, setLoadingVol] = useState(false);
  const [brightness, setBrightnessState] = useState(0);
  const [loadingBrightness, setLoadingBrightness] = useState(false);

  /* Bluetooth */
  const [_btDevices, _setBtDevices] = useState<Array<{ mac: string; name: string; paired: boolean; connected: boolean; rssi?: number }>>([]);
  const [_btLoading, _setBtLoading] = useState(false);

  /* USB Write */
  const [_usbSource, _setUsbSource] = useState("");
  const [_usbTarget, _setUsbTarget] = useState("");
  const [_usbLoading, _setUsbLoading] = useState(false);

  /* Sleep Inhibit */
  const [_sleepInhibitActive, _setSleepInhibitActive] = useState(false);
  const [_sleepInhibitLoading, _setSleepInhibitLoading] = useState(false);

  /* Wake-on-LAN */
  const [_wolMac, _setWolMac] = useState("");
  const [_wolIp, _setWolIp] = useState("");
  const [_wolLoading, _setWolLoading] = useState(false);

  /* Timer/Cron */
  const [_timers, _setTimers] = useState<Array<{ name: string; active: boolean; lastTrigger?: string; nextTrigger?: string; unit: string }>>([]);
  const [_timerLoading, _setTimerLoading] = useState(false);
  const [_timerName, _setTimerName] = useState("");
  const [_timerCommand, _setTimerCommand] = useState("");
  const [_timerSchedule, _setTimerSchedule] = useState("@daily");

  /* Mail */
  const [_mailTo, _setMailTo] = useState("");
  const [_mailSubject, _setMailSubject] = useState("");
  const [_mailBody, _setMailBody] = useState("");
  const [_mailLoading, _setMailLoading] = useState(false);
  const [_mailSmtpHost, _setMailSmtpHost] = useState("smtp.gmail.com");
  const [_mailSmtpPort, _setMailSmtpPort] = useState(587);
  const [_mailImapHost, _setMailImapHost] = useState("imap.gmail.com");
  const [_mailImapPort, _setMailImapPort] = useState(993);
  const [_mailUser, _setMailUser] = useState("");
  const [_mailPass, _setMailPass] = useState("");

  // Mail provider presets - auto-fill SMTP/IMAP settings
  const MAIL_PROVIDERS = {
    gmail: {
      label: "Gmail",
      smtpHost: "smtp.gmail.com",
      smtpPort: 587,
      imapHost: "imap.gmail.com",
      imapPort: 993,
    },
    outlook: {
      label: "Outlook / Hotmail",
      smtpHost: "smtp-mail.outlook.com",
      smtpPort: 587,
      imapHost: "outlook.office365.com",
      imapPort: 993,
    },
    yahoo: {
      label: "Yahoo Mail",
      smtpHost: "smtp.mail.yahoo.com",
      smtpPort: 465,
      imapHost: "imap.mail.yahoo.com",
      imapPort: 993,
    },
    protonmail: {
      label: "ProtonMail (Bridge)",
      smtpHost: "127.0.0.1",
      smtpPort: 1025,
      imapHost: "127.0.0.1",
      imapPort: 1143,
    },
    zoho: {
      label: "Zoho Mail",
      smtpHost: "smtp.zoho.com",
      smtpPort: 587,
      imapHost: "imap.zoho.com",
      imapPort: 993,
    },
    icloud: {
      label: "iCloud Mail",
      smtpHost: "smtp.mail.me.com",
      smtpPort: 587,
      imapHost: "imap.mail.me.com",
      imapPort: 993,
    },
    custom: {
      label: "Özel (Manuel)",
      smtpHost: "",
      smtpPort: 587,
      imapHost: "",
      imapPort: 993,
    },
  } as const;

  type MailProvider = keyof typeof MAIL_PROVIDERS;
  const [_mailProvider, _setMailProvider] = useState<MailProvider>("gmail");

  const handleMailProviderChange = (provider: MailProvider) => {
    _setMailProvider(provider);
    if (provider !== "custom") {
      const p = MAIL_PROVIDERS[provider];
      _setMailSmtpHost(p.smtpHost);
      _setMailSmtpPort(p.smtpPort);
      _setMailImapHost(p.imapHost);
      _setMailImapPort(p.imapPort);
    }
  };

  const showResult = (ok: boolean, message: string) => {
    setLastResult({ ok, message });
    const now = Date.now();
    setResultExpires(now + 4000);
    setTimeout(() => {
      if (resultExpires === now + 4000) setLastResult(null);
    }, 4200);
  };

  /* Gelen kutusu + İndirilenler + Çalışma süresi */
  const [_inbox, _setInbox] = useState<MailMessageItem[]>([]);
  const [_inboxLoading, _setInboxLoading] = useState(false);
  const [_inboxFolder, _setInboxFolder] = useState("INBOX");
  const [_downloads, _setDownloads] = useState<DownloadItem[]>([]);
  const [_downloadsLoading, _setDownloadsLoading] = useState(false);
  const [_uptime, _setUptime] = useState<string | null>(null);

  const handleInboxLoad = async () => {
    if (!_mailUser.trim() || !_mailPass.trim()) {
      showResult(false, "Önce yukarıdan kullanıcı ve şifre girin");
      return;
    }
    _setInboxLoading(true);
    try {
      const res = await mailList({
        config: {
          imapHost: _mailImapHost,
          imapPort: _mailImapPort,
          smtpHost: _mailSmtpHost,
          smtpPort: _mailSmtpPort,
          username: _mailUser,
          password: _mailPass,
          useTls: true,
        },
        folder: _inboxFolder || "INBOX",
        limit: 20,
      });
      _setInbox(res.messages);
      showResult(res.messages.length > 0, res.messages.length > 0 ? `${res.messages.length} e-posta yüklendi` : "Kutu boş");
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : "Gelen kutusu hatası");
    } finally {
      _setInboxLoading(false);
    }
  };

  const handleLoadDownloads = async () => {
    _setDownloadsLoading(true);
    try {
      _setDownloads(await listDownloads(20));
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : "İndirilenler hatası");
    } finally {
      _setDownloadsLoading(false);
    }
  };

  const handleLoadUptime = async () => {
    try {
      const u = await getUptime();
      _setUptime(u.uptime_human);
    } catch {
      _setUptime(null);
    }
  };

  const handleOpenUrl = async (url: string) => {
    try {
      const res = await openUrl(url);
      if (!res.success) showResult(false, res.error ?? "Bağlantı açılamadı");
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : "Bağlantı hatası");
    }
  };

  const handleMailSend = async () => {
    if (!_mailTo.trim() || !_mailSubject.trim() || !_mailBody.trim() || !_mailUser.trim() || !_mailPass.trim()) {
      showResult(false, "Tüm alanları doldurun (alıcı, konu, içerik, kullanıcı, şifre)");
      return;
    }
    _setMailLoading(true);
    try {
      const res = await mailSend({
        config: {
          imapHost: _mailImapHost,
          imapPort: _mailImapPort,
          smtpHost: _mailSmtpHost,
          smtpPort: _mailSmtpPort,
          username: _mailUser,
          password: _mailPass,
          useTls: true,
        },
        to: _mailTo.split(",").map((s) => s.trim()),
        subject: _mailSubject,
        body: _mailBody,
      });
      if (res.success) {
        showResult(true, "E-posta gönderildi");
        _setMailTo("");
        _setMailSubject("");
        _setMailBody("");
      } else {
        showResult(false, res.error ?? "Gönderim başarısız");
      }
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : "E-posta hatası");
    } finally {
      _setMailLoading(false);
    }
  };

  const loadWifi = async () => {
    setWifiLoading(true);
    try {
      const res = await wifiStatus();
      setWifiEnabled(res.enabled);
      setWifiSsid(res.ssid ?? null);
    } catch {
      setWifiEnabled(false);
      setWifiSsid(null);
    } finally {
      setWifiLoading(false);
    }
  };

  const handleWifiToggle = async () => {
    setWifiLoading(true);
    try {
      const res = await wifiToggle({ enable: !wifiEnabled });
      if (res.success) {
        setWifiEnabled(!wifiEnabled);
        loadWifi();
      } else {
        showResult(false, res.error ?? "WiFi değiştirilemedi");
      }
    } catch {
      showResult(false, "WiFi işlemi başarısız");
    } finally {
      setWifiLoading(false);
    }
  };

  const handleNotify = async () => {
    if (!notifyTitle.trim()) return;
    try {
      const res = await notify({ title: notifyTitle.trim(), body: notifyBody.trim() || undefined });
      if (res.success) {
        showResult(true, "Bildirim gönderildi");
        setNotifyTitle("");
        setNotifyBody("");
      } else {
        showResult(false, res.error ?? "Bildirim gönderilemedi");
      }
    } catch {
      showResult(false, "Bildirim hatası");
    }
  };

  const loadUpdates = async () => {
    setUpdatesLoading(true);
    setUpdatesError("");
    try {
      const res = await systemUpdates();
      setUpdatesCount(res.count);
      setUpdatesLoaded(true);
    } catch (err) {
      setUpdatesError(err instanceof Error ? err.message : "Güncellemeler denetlenemedi");
    } finally {
      setUpdatesLoading(false);
    }
  };

  const handlePower = async (kind: PowerKind) => {
    setPendingPower(kind);
    setConfirmingPower(true);
  };

  const cancelPower = () => {
    setPendingPower(null);
    setConfirmingPower(false);
  };

  const executePower = async (kind: PowerKind) => {
    try {
      const res = await systemPower({ action: kind });
      cancelPower();
      if (res.success) {
        showResult(true, `${POWER_LABELS[kind].label} komutu gönderildi`);
      } else {
        showResult(false, res.error ?? `${kind} başarısız`);
      }
    } catch (err) {
      cancelPower();
      showResult(false, err instanceof Error ? err.message : `${kind} hatası`);
    }
  };

  const loadProcesses = async () => {
    setLoadingProcs(true);
    setProcError("");
    try {
      const data = await processList();
      setProcesses(data);
    } catch (err) {
      setProcError(err instanceof Error ? err.message : "İşlem listesi alınamadı");
    } finally {
      setLoadingProcs(false);
    }
  };

  const killProcess = async (pid: number) => {
    try {
      const res = await processKill({ pid, signal: "TERM" });
      if (res.success) {
        showResult(true, `İşlem ${pid} sonlandırıldı`);
        loadProcesses();
      } else {
        showResult(false, res.error ?? `İşlem ${pid} sonlandırılamadı`);
      }
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : `İşlem ${pid} hatası`);
    }
  };

  const handleLaunchApp = async () => {
    if (!appInput.trim()) return;
    try {
      const res = await launchApp(appInput.trim());
      if (res.success) {
        showResult(true, `Uygulama başlatıldı: ${appInput}`);
        setAppInput("");
      } else {
        showResult(false, res.error ?? "Uygulama başlatılamadı");
      }
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : "Uygulama hatası");
    }
  };

  const handleOpenFile = async () => {
    if (!fileInput.trim()) return;
    try {
      const res = await openFile(fileInput.trim());
      if (res.success) {
        showResult(true, `Dosya açıldı: ${fileInput}`);
        setFileInput("");
      } else {
        showResult(false, res.error ?? "Dosya açılamadı");
      }
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : "Dosya hatası");
    }
  };

  const handleOpenVideo = async () => {
    if (!videoInput.trim()) return;
    try {
      const res = await openVideo(videoInput.trim());
      if (res.success) {
        showResult(true, `Video açıldı: ${videoInput}`);
        setVideoInput("");
      } else {
        showResult(false, res.error ?? "Video açılamadı");
      }
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : "Video hatası");
    }
  };

  const handleMouseMove = async () => {
    const x = parseInt(mouseX, 10);
    const y = parseInt(mouseY, 10);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      showResult(false, "Geçerli X/Y koordinatları girin");
      return;
    }
    try {
      const res = await inputMouseMove(x, y);
      if (res.success) {
        showResult(true, `Fare hareket ettirildi: (${x}, ${y})`);
      } else {
        showResult(false, res.error ?? "Fare hareketi başarısız");
      }
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : "Fare hareketi hatası");
    }
  };

  const handleMouseClick = async () => {
    const x = parseInt(mouseX, 10);
    const y = parseInt(mouseY, 10);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      showResult(false, "Geçerli X/Y koordinatları girin");
      return;
    }
    try {
      const res = await inputMouseClick(x, y, "left");
      if (res.success) {
        showResult(true, `Fare tıklandı: (${x}, ${y})`);
      } else {
        showResult(false, res.error ?? "Fare tıklaması başarısız");
      }
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : "Fare tıklama hatası");
    }
  };

  const handleCaptureScreen = async () => {
    setScreenLoading(true);
    setScreenError(null);
    try {
      const res = await captureScreen();
      setScreenImage(res.imageBase64 || null);
      showResult(true, "Ekran görüntüsü alındı");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Ekran görüntüsü alınamadı";
      setScreenError(msg);
      showResult(false, msg);
    } finally {
      setScreenLoading(false);
    }
  };

  const handleStartScreenStream = async () => {
    if (screenStreamActive) return;
    try {
      const res = await startScreenStream({ quality: 70, fps: 5 });
      if (res.success) {
        setScreenStreamActive(true);
        setStreamFps(res.fps);
      } else {
        showResult(false, res.error ?? "Akış başlatılamadı");
      }
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : "Akış hatası");
    }
  };

  const handleStopScreenStream = async () => {
    if (!screenStreamActive) return;
    try {
      await stopScreenStream();
      setScreenStreamActive(false);
      setStreamImage(null);
      setStreamFps(0);
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : "Akış durdurulamadı");
    }
  };

  const handleKeyboardType = async () => {
    if (!keyText.trim()) return;
    try {
      const res = await inputKeyboardType(keyText);
      if (res.success) {
        showResult(true, "Yazı gönderildi");
        setKeyText("");
      } else {
        showResult(false, res.error ?? "Yazı gönderilemedi");
      }
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : "Yazı hatası");
    }
  };

  const handleKeyboardPress = async () => {
    if (!keyPress.trim()) return;
    try {
      const res = await inputKeyboardPress(keyPress);
      if (res.success) {
        showResult(true, `Tuş basıldı: ${keyPress}`);
        setKeyPress("");
      } else {
        showResult(false, res.error ?? "Tuş basılamadı");
      }
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : "Tuş hatası");
    }
  };

  /* Paket yükleme yardımcıısı (tek bildirim alanını kullanır) */
  const runInstall = async (
    label: string,
    fn: () => Promise<InstallResult>,
    clearInput: () => void
  ) => {
    setInstallLoading(true);
    try {
      const res = await fn();
      const msg = res.ok
        ? `Yüklendi${res.target ? ": " + res.target : ""}${
            res.detail ? " — " + res.detail : ""
          }`
        : res.error ?? `${label} başarısız`;
      showResult(res.ok, msg);
      if (res.ok) clearInput();
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : `${label} hatası`);
    } finally {
      setInstallLoading(false);
    }
  };

  const handleInstallDnf = () =>
    runInstall(
      "DNF",
      () => installDnf(dnfInput.trim()),
      () => setDnfInput("")
    );

  const handleInstallFlatpak = () =>
    runInstall(
      "Flatpak",
      () => installFlatpak(flatpakInput.trim()),
      () => setFlatpakInput("")
    );

  const handleInstallRpm = () =>
    runInstall("RPM", () => installRpm(rpmInput.trim()), () => setRpmInput(""));

  const handleCloneGithub = () =>
    runInstall(
      "GitHub",
      () => cloneGithub(githubInput.trim()),
      () => setGithubInput("")
    );

  /* Sistem bilgisi */
  const loadSystemInfo = async () => {
    setLoadingSysInfo(true);
    try {
      const info = await getSystemInfo();
      if (info) setSystemInfo(info);
    } catch {
      /* sessiz geç */
    } finally {
      setLoadingSysInfo(false);
    }
  };

  const handleSetVolume = async (vol: number) => {
    setLoadingVol(true);
    try {
      const res = await setVolume({ volume: vol });
      if (res.success) {
        setVolumeState(vol);
        setMuted(vol === 0);
      }
    } catch {
      /* sessiz geç */
    } finally {
      setLoadingVol(false);
    }
  };

  const handleSetBrightness = async (pct: number) => {
    setLoadingBrightness(true);
    try {
      const res = await setBrightness({ percent: pct });
      if (res.success) {
        setBrightnessState(pct);
      }
    } catch {
      /* sessiz geç */
    } finally {
      setLoadingBrightness(false);
    }
  };

  // Canlı ekran karelerini dinle
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    (async () => {
      unlisten = await onScreenFrame((frame) => {
        setStreamImage(frame.image_b64 || null);
      });
    })();
    return () => {
      unlisten?.();
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-ink-950/95 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="PC Kontrol"
      onClick={onClose}
    >
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/[0.07] px-5">
        <p className="eyebrow flex items-center gap-2">
          <PowerIcon className="h-4 w-4 text-signal" />
          PC Kontrol
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label="PC Kontrol panelini kapat"
          className="icon-btn"
        >
          <XIcon className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-4">
        {/* Sonuç bildirimi */}
        {lastResult && Date.now() < resultExpires && (
          <div
            role="status"
            className={`animate-fade-up flex items-center gap-2.5 rounded-xl border px-3.5 py-3 shadow-cockpit ${
              lastResult.ok
                ? "border-emerald-500/35 bg-emerald-500/[0.08] text-emerald-200"
                : "border-red-500/40 bg-red-500/[0.08] text-red-200"
            }`}
          >
            {lastResult.ok ? (
              <CheckIcon className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <p className="min-w-0 flex-1 text-sm leading-5">{lastResult.message}</p>
            <button
              type="button"
              onClick={() => setLastResult(null)}
              aria-label="Bildirimi kapat"
              className="shrink-0 rounded-md p-1 text-slate-500 hover:bg-white/10"
            >
              <XIcon className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Sistem Gücü */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <PowerIcon className="h-4 w-4 text-signal shrink-0" />
            <h3 className="font-bold text-sm tracking-tight text-white">Sistem Gücü</h3>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {Object.entries(POWER_LABELS).map(([kind, meta]) => {
              const k = kind as PowerKind;
              const isPending = pendingPower === k;
              const isConfirming = confirmingPower && pendingPower === k;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => (isConfirming ? executePower(k) : handlePower(k))}
                  disabled={isPending || confirmingPower}
                  className={`flex flex-col items-center gap-2 rounded-lg border px-3 py-3 font-mono text-xs transition ${
                    isConfirming
                      ? "bg-amber-400/10 border-amber-400 text-amber-300"
                      : isPending
                        ? "bg-white/10 border-white/20 text-slate-400"
                        : `border-white/[0.07] hover:border-white/20 hover:text-white ${meta.color}`
                  }`}
                >
                  <meta.icon className={`h-5 w-5 ${isPending ? "opacity-50" : ""}`} />
                  <span>{meta.label}</span>
                  <span className="text-[10px] opacity-70">{meta.hint}</span>
                </button>
              );
            })}
          </div>
          {confirmingPower && pendingPower && (
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-400/50 bg-amber-400/[0.08] px-3 py-2">
              <AlertIcon className="h-4 w-4 shrink-0 text-amber-400" />
              <span className="text-xs text-amber-300">
                {POWER_LABELS[pendingPower].label} onaylandı. Tekrar tıklayarak uygula.
              </span>
              <button
                type="button"
                onClick={cancelPower}
                className="ml-auto shrink-0 rounded-md p-1 text-amber-500 hover:bg-amber-400/10"
              >
                <XIcon className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </section>

        {/* İşlem Listesi */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ActivityIcon className="h-4 w-4 text-signal shrink-0" />
              <h3 className="font-bold text-sm tracking-tight text-white">Çalışan İşlemler</h3>
            </div>
            <button
              type="button"
              onClick={loadProcesses}
              disabled={loadingProcs}
              className="btn-ghost text-[11px] px-2 py-1 hover:bg-white/10"
            >
              {loadingProcs ? "Yükleniyor…" : "Yenile"}
            </button>
          </div>
          {procError && (
            <p className="mb-2 text-xs text-red-400">{procError}</p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead>
                <tr className="border-b border-white/10 text-slate-500">
                  <th className="pb-1.5 font-medium">PID</th>
                  <th className="pb-1.5 font-medium">İsim</th>
                  <th className="pb-1.5 font-medium text-right">CPU %</th>
                  <th className="pb-1.5 font-medium text-right">Bellek %</th>
                  <th className="pb-1.5 font-medium text-right">İşlem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {processes.slice(0, 15).map((p) => (
                  <tr key={p.pid} className="hover:bg-white/[0.02]">
                    <td className="py-1 font-mono text-slate-400">{p.pid}</td>
                    <td className="py-1 truncate max-w-[120px] text-slate-200">{p.name}</td>
                    <td className="py-1 font-mono text-right text-slate-300">{p.cpu_pct.toFixed(1)}</td>
                    <td className="py-1 font-mono text-right text-slate-300">{p.mem_pct.toFixed(1)}</td>
                    <td className="py-1 text-right">
                      <button
                        type="button"
                        onClick={() => void killProcess(p.pid)}
                        className="text-xs text-red-400 hover:text-red-300 underline underline-offset-2"
                        title={`İşlem ${p.pid} sonlandır`}
                      >
                        Sonlandır
                      </button>
                    </td>
                  </tr>
                ))}
                {processes.length === 0 && !loadingProcs && (
                  <tr>
                    <td colSpan={5} className="py-3 text-center text-slate-500 text-xs">
                      İşlem yok (listeyi yenileyin)
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Uygulama Başlat */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <PlayIcon className="h-4 w-4 text-signal shrink-0" />
            <h3 className="font-bold text-sm tracking-tight text-white">Uygulama Başlat</h3>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Uygulama adı (ör. firefox, terminal)"
              value={appInput}
              onChange={(e) => setAppInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleLaunchApp()}
              className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-3 py-2 font-mono text-sm text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleLaunchApp}
              className="btn-signal text-xs px-3"
            >
              Başlat
            </button>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            gtk-launch ile desktop dosyası veya doğrudan komut çalıştırır.
          </p>
        </section>

        {/* Dosya / Video Aç */}
        <section className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
            <div className="mb-3 flex items-center gap-2">
              <FileIcon className="h-4 w-4 text-signal shrink-0" />
              <h3 className="font-bold text-sm tracking-tight text-white">Dosya Aç</h3>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="/home/ilkaycan/belge.pdf"
                value={fileInput}
                onChange={(e) => setFileInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleOpenFile()}
                className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-3 py-2 font-mono text-sm text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
              <button type="button" onClick={handleOpenFile} className="btn-signal text-xs px-3">
                Aç
              </button>
            </div>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
            <div className="mb-3 flex items-center gap-2">
              <VideoIcon className="h-4 w-4 text-signal shrink-0" />
              <h3 className="font-bold text-sm tracking-tight text-white">Video Aç</h3>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="/home/ilkaycan/video.mp4"
                value={videoInput}
                onChange={(e) => setVideoInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleOpenVideo()}
                className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-3 py-2 font-mono text-sm text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
              <button type="button" onClick={handleOpenVideo} className="btn-signal text-xs px-3">
                Aç
              </button>
            </div>
          </div>
        </section>

        {/* Paket / Uygulama Yükle */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <PackageIcon className="h-4 w-4 text-signal shrink-0" />
            <h3 className="font-bold text-sm tracking-tight text-white">
              Paket / Uygulama Yükle
            </h3>
          </div>
          <p className="mb-3 text-xs text-slate-500">
            Gerçek kurum için uygun yetki seviyesi gerekir (DNF/RPM =
            level 3/sudo, Flatpak = level 2). Sidecar dry-run iken sadece
            simüle eder.
          </p>
          <div className="space-y-2">
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Paket adı (ör. firefox)"
                value={dnfInput}
                onChange={(e) => setDnfInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleInstallDnf()}
                className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-3 py-2 font-mono text-sm text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleInstallDnf}
                disabled={installLoading}
                className="btn-signal text-xs px-3"
              >
                {installLoading ? "Yükleniyor…" : "DNF Kur"}
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Paket kimliği (ör. org.mozilla.firefox)"
                value={flatpakInput}
                onChange={(e) => setFlatpakInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleInstallFlatpak()}
                className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-3 py-2 font-mono text-sm text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleInstallFlatpak}
                disabled={installLoading}
                className="btn-signal text-xs px-3"
              >
                {installLoading ? "Yükleniyor…" : "Flatpak Kur"}
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="/yol/to/paket.rpm"
                value={rpmInput}
                onChange={(e) => setRpmInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleInstallRpm()}
                className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-3 py-2 font-mono text-sm text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleInstallRpm}
                disabled={installLoading}
                className="btn-signal text-xs px-3"
              >
                {installLoading ? "Yükleniyor…" : "RPM Kur"}
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="https://github.com/kullanici/depo"
                value={githubInput}
                onChange={(e) => setGithubInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleCloneGithub()}
                className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-3 py-2 font-mono text-sm text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleCloneGithub}
                disabled={installLoading}
                className="btn-signal text-xs px-3"
              >
                {installLoading ? "Yükleniyor…" : "Klonla"}
              </button>
            </div>
          </div>
        </section>

        {/* Sistem Bilgisi — Disk, Pil, Ağ */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <DiskIcon className="h-4 w-4 text-signal shrink-0" />
            <h3 className="font-bold text-sm tracking-tight text-white">Sistem Bilgisi</h3>
          </div>
          <button
            type="button"
            onClick={loadSystemInfo}
            disabled={loadingSysInfo}
            className="btn-ghost text-[11px] px-2 py-1 hover:bg-white/10"
          >
            {loadingSysInfo ? "Yükleniyor…" : "Yenile"}
          </button>
          {systemInfo && (
            <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* Disk */}
              <div className="rounded-lg border border-white/[0.07] bg-ink-850 p-3">
                <div className="flex items-center gap-2 mb-2">
                  <DiskIcon className="h-3 w-3 text-signal shrink-0" />
                  <span className="font-mono text-xs text-slate-300">Disk</span>
                </div>
                <div className="mb-1 font-mono text-xs text-slate-200">
                  {systemInfo.disk.used_gb.toFixed(1)} GB /{" "}
                  {systemInfo.disk.total_gb.toFixed(1)} GB
                </div>
                <div className="w-full bg-white/[0.05] rounded-full h-2">
                  <div
                    className={`bg-amber-400 h-2 rounded-full transition-all duration-300`}
                    style={{ width: `${Math.min(100, systemInfo.disk.pct)}%` }}
                  />
                </div>
                <span className="text-[10px] text-slate-500">
                  %{systemInfo.disk.pct.toFixed(0)} kullanım
                </span>
              </div>
              {/* Pil */}
              <div className="rounded-lg border border-white/[0.07] bg-ink-850 p-3">
                <div className="flex items-center gap-2 mb-2">
                  <BatteryIcon className="h-3 w-3 text-signal shrink-0" />
                  <span className="font-mono text-xs text-slate-300">Pil</span>
                </div>
                {systemInfo.battery.present ? (
                  <>
                    <div className="mb-1 font-mono text-xs text-slate-200">
                      {systemInfo.battery.percent ?? 0}%
                    </div>
                    <div className="w-full bg-white/[0.05] rounded-full h-2">
                      <div
                        className={`bg-emerald-400 h-2 rounded-full transition-all duration-300`}
                        style={{
                          width: `${systemInfo.battery.percent ?? 0}%`,
                        }}
                      />
                    </div>
                    <span className="text-[10px]">
                      {systemInfo.battery.charging
                        ? "Şarj oluyor"
                        : systemInfo.battery.percent === 0
                          ? "Şarj yok"
                        : "Şarj değil"}
                    </span>
                  </>
                ) : (
                  <span className="text-[10px] text-slate-500">Pil bilgisi yok</span>
                )}
              </div>
              {/* Ağ */}
              <div className="rounded-lg border border-white/[0.07] bg-ink-850 p-3">
                <div className="flex items-center gap-2 mb-2">
                  <NetworkIcon className="h-3 w-3 text-signal shrink-0" />
                  <span className="font-mono text-xs text-slate-300">Ağ</span>
                </div>
                {systemInfo.network.length > 0 ? (
                  <ul className="space-y-1 text-xs text-slate-200">
                    {systemInfo.network.map((n) => (
                      <li key={n.interface} className="flex justify-between">
                        <span className="font-mono">{n.interface}</span>
                        <span className="flex items-center gap-1">
                          {n.up ? (
                            <span className="text-emerald-300">●</span>
                          ) : (
                            <span className="text-red-400">●</span>
                          )}
                          {n.ip || "—"}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span className="text-[10px] text-slate-500">Ağ bilgisi yok</span>
                )}
              </div>
            </div>
          )}
          {!systemInfo && !loadingSysInfo && (
            <p className="mt-3 text-[10px] text-slate-500 text-center">
              "Yenile" ile sistem bilgisi alınır
            </p>
          )}
        </section>

        {/* Ses Kontrolü */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <VolumeIcon className="h-4 w-4 text-signal shrink-0" />
            <h3 className="font-bold text-sm tracking-tight text-white">Ses Kontrolü</h3>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void handleSetVolume(muted ? 50 : 0)}
              disabled={loadingVol}
              className="p-1.5 hover:bg-white/10 rounded-lg transition"
            >
              {muted ? (
                <VolumeMuteIcon className="h-4 w-4 text-signal" />
              ) : (
                <VolumeIcon className="h-4 w-4 text-signal" />
              )}
            </button>
            <div className="flex-1">
              <input
                type="range"
                min="0"
                max="100"
                value={volume}
                onChange={(e) => void handleSetVolume(parseInt(e.target.value, 10))}
                disabled={loadingVol}
                className="w-full accent-amber-400 h-1 bg-white/[0.05] rounded-lg appearance-none cursor-pointer"
              />
              <div className="flex justify-between mt-1 text-[10px] text-slate-500">
                <span>Sessiz</span>
                <span>{volume}%</span>
                <span>Maks</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleSetVolume(Math.min(100, volume + 10))}
              disabled={loadingVol || volume >= 100}
              className="text-xs btn-ghost px-2 py-1 hover:bg-white/10"
            >
              +
            </button>
            <button
              type="button"
              onClick={() => void handleSetVolume(Math.max(0, volume - 10))}
              disabled={loadingVol || volume <= 0}
              className="text-xs btn-ghost px-2 py-1 hover:bg-white/10"
            >
              –
            </button>
          </div>
          <p className="mt-2 text-[10px] text-slate-500">
            pactl / amixer gerekli (PipeWire/PulseAudio veya ALSA)
          </p>
        </section>

        {/* Parlaklık Kontrolü */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <BrightnessIcon className="h-4 w-4 text-signal shrink-0" />
            <h3 className="font-bold text-sm tracking-tight text-white">Parlaklık Kontrolü</h3>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <input
                type="range"
                min="0"
                max="100"
                value={brightness}
                onChange={(e) =>
                  void handleSetBrightness(parseInt(e.target.value, 10))
                }
                disabled={loadingBrightness}
                className="w-full accent-blue-400 h-1 bg-white/[0.05] rounded-lg appearance-none cursor-pointer"
              />
              <div className="flex justify-between mt-1 text-[10px] text-slate-500">
                <span>Düşük</span>
                <span>{brightness}%</span>
                <span>Yüksek</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleSetBrightness(Math.min(100, brightness + 10))}
              disabled={loadingBrightness || brightness >= 100}
              className="text-xs btn-ghost px-2 py-1 hover:bg-white/10"
            >
              +
            </button>
            <button
              type="button"
              onClick={() => void handleSetBrightness(Math.max(0, brightness - 10))}
              disabled={loadingBrightness || brightness <= 0}
              className="text-xs btn-ghost px-2 py-1 hover:bg-white/10"
            >
              –
            </button>
          </div>
          <p className="mt-2 text-[10px] text-slate-500">
            brightnessctl gerekli (intel_backlight veya acpi_video0)
          </p>
        </section>

        {/* Fare ve Klavye */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <div className="flex items-center gap-1">
              <MouseIcon className="h-3.5 w-3.5 text-signal shrink-0" />
              <KeyboardIcon className="h-3.5 w-3.5 text-signal shrink-0" />
            </div>
            <h3 className="font-bold text-sm tracking-tight text-white">Girdi (Fare/Klavye)</h3>
          </div>
          <p className="mb-3 text-xs text-slate-500">
            ydotool gerekli: <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-100">sudo dnf install ydotool</code> ve ydotoold çalışmalı
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="X"
                  value={mouseX}
                  onChange={(e) => setMouseX(e.target.value)}
                  className="flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-2.5 py-2 font-mono text-sm text-slate-200 focus:border-amber-500 focus:outline-none"
                />
                <input
                  type="text"
                  placeholder="Y"
                  value={mouseY}
                  onChange={(e) => setMouseY(e.target.value)}
                  className="flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-2.5 py-2 font-mono text-sm text-slate-200 focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleMouseMove}
                  className="flex-1 btn-ghost text-xs py-2 hover:bg-white/10"
                >
                  Fareyi Taşı
                </button>
                <button
                  type="button"
                  onClick={handleMouseClick}
                  className="flex-1 btn-ghost text-xs py-2 hover:bg-white/10"
                >
                  Tıkla
                </button>
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Yazılacak metin"
                  value={keyText}
                  onChange={(e) => setKeyText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleKeyboardType()}
                  className="flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-3 py-2 font-mono text-sm text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleKeyboardType}
                  className="btn-signal text-xs px-3"
                >
                  Yaz
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Tuş (ör. enter, esc)"
                  value={keyPress}
                  onChange={(e) => setKeyPress(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleKeyboardPress()}
                  className="flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-3 py-2 font-mono text-sm text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleKeyboardPress}
                  className="btn-signal text-xs px-3"
                >
                  Bas
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Ekran Yakalama */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <CameraIcon className="h-3.5 w-3.5 text-signal shrink-0" />
            <h3 className="font-bold text-sm tracking-tight text-white">Ekran Yakalama</h3>
          </div>
          <p className="mb-3 text-xs text-slate-500">
            Python sidecar ile masaüstü ekran görüntüsü alınır.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleCaptureScreen()}
              disabled={screenLoading}
              className="btn-signal text-xs px-3"
            >
              {screenLoading ? "Alınıyor…" : "Ekranı Yakala"}
            </button>
          </div>
          {screenError && (
            <p className="mt-2 text-[11px] text-red-400">{screenError}</p>
          )}
          {screenImage && (
            <div className="mt-3 rounded-lg border border-white/[0.1] bg-ink-850 overflow-hidden max-w-[400px] max-h-[240px] flex items-center justify-center">
              <img
                src={`data:image/png;base64,${screenImage}`}
                alt="Ekran"
                className="max-w-full max-h-full object-contain"
              />
            </div>
          )}
        </section>

        {/* Canlı Ekran Akışı */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <MonitorIcon className="h-3.5 w-3.5 text-signal shrink-0" />
            <h3 className="font-bold text-sm tracking-tight text-white">Canlı Ekran</h3>
          </div>
          <p className="mb-2 text-xs text-slate-500">
            Gerçek zamanlı ekran akışı (yaklaşık {streamFps} fps). grim gerekli.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleStartScreenStream()}
              disabled={screenStreamActive}
              className={`flex-1 btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] ${screenStreamActive ? "bg-amber-400/20 text-amber-200 border-amber-400/40" : "hover:bg-white/10"}`}
            >
              {screenStreamActive ? "Akışta…" : "Akışı Başlat"}
            </button>
            <button
              type="button"
              onClick={() => void handleStopScreenStream()}
              disabled={!screenStreamActive}
              className="flex-1 btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10"
            >
              Durdur
            </button>
          </div>
          {streamImage && (
            <div className="mt-2 rounded-lg border border-white/[0.1] bg-ink-850 overflow-hidden max-w-[400px] max-h-[240px] flex items-center justify-center">
              <img
                src={`data:image/jpeg;base64,${streamImage}`}
                alt="Canlı ekran"
                className="max-w-full max-h-full object-contain"
              />
            </div>
          )}
          {!streamImage && !screenStreamActive && (
            <p className="mt-2 text-[11px] text-slate-500">
              "Akışı Başlat" ile canlı ekranı görebilirsiniz.
            </p>
          )}
        </section>

        {/* WiFi */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <WifiIcon className="h-4 w-4 text-signal shrink-0" />
            <h3 className="font-bold text-sm tracking-tight text-white">WiFi</h3>
          </div>
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleWifiToggle}
              disabled={wifiLoading}
              className={`flex-1 btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 ${wifiEnabled ? "text-blue-400" : "text-slate-500"}`}
            >
              {wifiLoading ? "Yükleniyor…" : wifiEnabled ? "WiFi Kapat" : "WiFi Aç"}
            </button>
            <p className="text-[11px] text-slate-400">
              {wifiEnabled ? `Bağlı: ${wifiSsid ?? "—"}` : "Kapalı"}
            </p>
          </div>
        </section>

        {/* Hızlı Erişim: Müzik / Web */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <MusicIcon className="h-4 w-4 text-signal shrink-0" />
            <h3 className="font-bold text-sm tracking-tight text-white">Hızlı Erişim</h3>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => void handleOpenUrl("https://open.spotify.com")}
              className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 flex items-center justify-center gap-2"
            >
              <SpotifyIcon className="h-4 w-4 text-green-400 shrink-0" />
              <span>Spotify</span>
            </button>
            <button
              type="button"
              onClick={() => void handleOpenUrl("https://music.youtube.com")}
              className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 flex items-center justify-center gap-2"
            >
              <YouTubeIcon className="h-4 w-4 text-red-400 shrink-0" />
              <span>YT Music</span>
            </button>
            <button
              type="button"
              onClick={() => void handleOpenUrl("https://music.apple.com")}
              className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 flex items-center justify-center gap-2"
            >
              <MusicIcon className="h-4 w-4 text-pink-400 shrink-0" />
              <span>Apple Music</span>
            </button>
            <button
              type="button"
              onClick={() => void handleOpenUrl("https://mail.google.com")}
              className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 flex items-center justify-center gap-2"
            >
              <MailIcon className="h-4 w-4 text-red-400 shrink-0" />
              <span>Gmail</span>
            </button>
            <button
              type="button"
              onClick={() => void handleOpenUrl("https://www.icloud.com/mail")}
              className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 flex items-center justify-center gap-2"
            >
              <MailIcon className="h-4 w-4 text-sky-400 shrink-0" />
              <span>iCloud Mail</span>
            </button>
            <button
              type="button"
              onClick={() => void handleOpenUrl("https://www.youtube.com")}
              className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 flex items-center justify-center gap-2"
            >
              <YouTubeIcon className="h-4 w-4 text-red-500 shrink-0" />
              <span>YouTube</span>
            </button>
            <button
              type="button"
              onClick={() => void handleOpenUrl("https://github.com")}
              className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 flex items-center justify-center gap-2"
            >
              <LinkIcon className="h-4 w-4 text-slate-300 shrink-0" />
              <span>GitHub</span>
            </button>
            <button
              type="button"
              onClick={() => void handleOpenUrl("https://duckduckgo.com")}
              className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 flex items-center justify-center gap-2"
            >
              <LinkIcon className="h-4 w-4 text-orange-400 shrink-0" />
              <span>Arama</span>
            </button>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            Tarayıcıda açılır (xdg-open). Yerel uygulamalar: <code className="font-mono bg-white/5 px-1 rounded">spotify</code>, <code className="font-mono bg-white/5 px-1 rounded">firefox</code> vb. "Uygulama Başlat"tan da açılabilir.
          </p>
        </section>

        {/* İndirilenler + Çalışma Süresi */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <DownloadIcon className="h-4 w-4 text-signal shrink-0" />
              <h3 className="font-bold text-sm tracking-tight text-white">İndirilenler</h3>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => void handleLoadUptime()} className="btn-ghost text-[11px] px-2 py-1 hover:bg-white/10">
                Süre {_uptime ? `: ${_uptime}` : ""}
              </button>
              <button type="button" onClick={() => void handleLoadDownloads()} disabled={_downloadsLoading} className="btn-ghost text-[11px] px-2 py-1 hover:bg-white/10">
                {_downloadsLoading ? "Yükleniyor…" : "Yenile"}
              </button>
            </div>
          </div>
          {_downloads.length === 0 ? (
            <p className="text-[11px] text-slate-500">Henüz liste yok — "Yenile"ye bas.</p>
          ) : (
            <ul className="space-y-1.5">
              {_downloads.map((d) => (
                <li key={d.path} className="flex items-center gap-2 text-xs">
                  <button type="button" onClick={() => void openFile(d.path)} className="min-w-0 flex-1 truncate text-left text-slate-200 hover:text-amber-300 hover:underline" title={d.path}>
                    {d.name}
                  </button>
                  <span className="shrink-0 font-mono text-[10px] text-slate-500">{(d.size / 1024).toFixed(0)} KB</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Bildirim */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <NotificationIcon className="h-4 w-4 text-signal shrink-0" />
            <h3 className="font-bold text-sm tracking-tight text-white">Bildirim Gönder</h3>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Başlık (ör. Güncelleme hazır)"
              value={notifyTitle}
              onChange={(e) => setNotifyTitle(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-3 py-2 font-mono text-sm text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleNotify}
              className="btn-signal text-xs px-3"
            >
              Gönder
            </button>
          </div>
          <div className="mt-2 flex gap-2">
            <input
              type="text"
              placeholder="İçerik (isteğe bağlı)"
              value={notifyBody}
              onChange={(e) => setNotifyBody(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-3 py-2 font-mono text-sm text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
            />
          </div>
        </section>

        {/* Sistem Güncelleme */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UpdateIcon className="h-4 w-4 text-signal shrink-0" />
              <h3 className="font-bold text-sm tracking-tight text-white">Sistem Güncellemeleri</h3>
            </div>
            <button
              type="button"
              onClick={loadUpdates}
              disabled={updatesLoading}
              className="btn-ghost text-[11px] px-2 py-1 hover:bg-white/10"
            >
              {updatesLoading ? "Yükleniyor…" : "Denetle"}
            </button>
          </div>
          {updatesError && <p className="mb-2 text-xs text-red-400">{updatesError}</p>}
          {updatesCount > 0 ? (
            <div className="mb-2 p-3 rounded-lg bg-amber-500/[0.1] border border-amber-500/20">
              <p className="text-sm font-medium text-amber-300">{updatesCount} güncelleme mevcut</p>
            </div>
          ) : updatesLoaded && (
            <p className="text-xs text-emerald-400">Güncelleme yok — sistem güncel</p>
          )}
        </section>

        {/* ==================== v0.4.4: 30 Yeni Özellik ==================== */}

        {/* 1. WiFi & Bluetooth */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <WifiIcon className="h-4 w-4 text-signal shrink-0" />
            <h3 className="font-bold text-sm tracking-tight text-white">WiFi &amp; Bluetooth</h3>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void bluetoothStatus()}
                className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 w-full"
              >
                Bluetooth Durumu
              </button>
              <button
                type="button"
                onClick={() => void bluetoothToggle({ enable: true })}
                className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 w-full"
              >
                Bluetooth Aç
              </button>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void bluetoothDevices()}
                className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 w-full"
              >
                BT Cihazları
              </button>
              <button
                type="button"
                onClick={() => void wifiNetworks()}
                className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 w-full"
              >
                WiFi Ağları
              </button>
            </div>
          </div>
        </section>

        {/* 2. Ses & Ekran */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <SpeakerIcon className="h-4 w-4 text-signal shrink-0" />
            <h3 className="font-bold text-sm tracking-tight text-white">Ses &amp; Ekran</h3>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void audioSinks()}
                className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 w-full"
              >
                Ses Çıkışları
              </button>
              <button
                type="button"
                onClick={() => void audioSources()}
                className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 w-full"
              >
                Mikrofonlar
              </button>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void displayResolutions()}
                className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 w-full"
              >
                Çözünürlükler
              </button>
              <button
                type="button"
                onClick={() => void displayOrientations()}
                className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 w-full"
              >
                Ekran Yönleri
              </button>
            </div>
          </div>
        </section>

        {/* 3. Kullanıcı & Ekran Kilidi */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <UserIcon className="h-4 w-4 text-signal shrink-0" />
            <h3 className="font-bold text-sm tracking-tight text-white">Kullanıcı &amp; Kilit</h3>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void userList()}
                className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 w-full"
              >
                Kullanıcı Listesi
              </button>
              <button
                type="button"
                onClick={() => void screenLockTimeout()}
                className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 w-full"
              >
                Kilit Süresi
              </button>
            </div>
            <div className="space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Yeni kullanıcı"
                  className="flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-2.5 py-2 font-mono text-sm text-slate-200 focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="button"
                  className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10"
                >
                  Ekle
                </button>
              </div>
              <button
                type="button"
                onClick={() => void setScreenLockTimeout({ seconds: 300 })}
                className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 w-full"
              >
                Kilit 5 dakika
              </button>
            </div>
          </div>
        </section>

        {/* 4. Firewall & Servis */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <FirewallIcon className="h-4 w-4 text-signal shrink-0" />
            <h3 className="font-bold text-sm tracking-tight text-white">Firewall &amp; Servis</h3>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void firewallStatus()}
                className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 w-full"
              >
                Firewall Durumu
              </button>
              <button
                type="button"
                onClick={() => void serviceList()}
                className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 w-full"
              >
                Çalışan Servisler
              </button>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void firewallToggle({ enable: true })}
                className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 w-full"
              >
                Firewall Aç
              </button>
              <button
                type="button"
                onClick={() => void startupApps()}
                className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 w-full"
              >
                Başlangıç Uyg.
              </button>
            </div>
          </div>
        </section>

        {/* 5. Yazıcı & Sistem */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <PrinterIcon className="h-4 w-4 text-signal shrink-0" />
            <h3 className="font-bold text-sm tracking-tight text-white">Yazıcı &amp; Sistem</h3>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void printerList()}
                className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 w-full"
              >
                Yazıcılar
              </button>
              <button
                type="button"
                onClick={() => void cacheClean()}
                className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 w-full"
              >
                Önbellek Temizle
              </button>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void trashEmpty()}
                className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 w-full"
              >
                Çöp Boşalt
              </button>
              <button
                type="button"
                onClick={() => void systemLogs()}
                className="btn-ghost text-xs py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 w-full"
              >
                Sistem Günlükleri
              </button>
            </div>
          </div>
        </section>

        {/* 6. E-posta (SMTP/IMAP) */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <MailIcon className="h-4 w-4 text-signal shrink-0" />
            <h3 className="font-bold text-sm tracking-tight text-white">E-posta Gönder (SMTP)</h3>
          </div>
          <div className="space-y-3">
            {/* Provider seçici */}
            <div>
              <label htmlFor="mail-provider" className="field-label">
                Sağlayıcı
              </label>
              <select
                id="mail-provider"
                className="field-input"
                value={_mailProvider}
                onChange={(e) => handleMailProviderChange(e.target.value as MailProvider)}
                disabled={_mailLoading}
              >
                {(Object.keys(MAIL_PROVIDERS) as MailProvider[]).map((id) => (
                  <option key={id} value={id}>
                    {MAIL_PROVIDERS[id].label}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-slate-500">
                Sağlayıcı seçince SMTP/IMAP ayarları otomatik doldurulur. "Özel" seçersen manuel gir.
              </p>
            </div>

            {/* SMTP Ayarları */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="mail-smtp-host" className="field-label">
                  SMTP Host
                </label>
                <input
                  id="mail-smtp-host"
                  type="text"
                  className="field-input font-mono text-xs"
                  placeholder="smtp.gmail.com"
                  value={_mailSmtpHost}
                  onChange={(e) => _setMailSmtpHost(e.target.value)}
                  disabled={_mailLoading || _mailProvider !== "custom"}
                />
              </div>
              <div>
                <label htmlFor="mail-smtp-port" className="field-label">
                  SMTP Port
                </label>
                <input
                  id="mail-smtp-port"
                  type="number"
                  className="field-input font-mono text-xs w-full"
                  placeholder="587"
                  value={_mailSmtpPort}
                  onChange={(e) => _setMailSmtpPort(Number(e.target.value))}
                  disabled={_mailLoading || _mailProvider !== "custom"}
                />
              </div>
            </div>

            {/* IMAP Ayarları */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="mail-imap-host" className="field-label">
                  IMAP Host
                </label>
                <input
                  id="mail-imap-host"
                  type="text"
                  className="field-input font-mono text-xs"
                  placeholder="imap.gmail.com"
                  value={_mailImapHost}
                  onChange={(e) => _setMailImapHost(e.target.value)}
                  disabled={_mailLoading || _mailProvider !== "custom"}
                />
              </div>
              <div>
                <label htmlFor="mail-imap-port" className="field-label">
                  IMAP Port
                </label>
                <input
                  id="mail-imap-port"
                  type="number"
                  className="field-input font-mono text-xs w-full"
                  placeholder="993"
                  value={_mailImapPort}
                  onChange={(e) => _setMailImapPort(Number(e.target.value))}
                  disabled={_mailLoading || _mailProvider !== "custom"}
                />
              </div>
            </div>

            {/* Hesap Bilgileri */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="mail-user" className="field-label">
                  Kullanıcı (e-posta)
                </label>
                <input
                  id="mail-user"
                  type="email"
                  className="field-input"
                  placeholder="sen@gmail.com"
                  value={_mailUser}
                  onChange={(e) => _setMailUser(e.target.value)}
                  disabled={_mailLoading}
                />
              </div>
              <div>
                <label htmlFor="mail-pass" className="field-label">
                  Uygulama Şifresi
                </label>
                <input
                  id="mail-pass"
                  type="password"
                  className="field-input font-mono text-xs"
                  placeholder="16 haneli uygulama şifresi"
                  value={_mailPass}
                  onChange={(e) => _setMailPass(e.target.value)}
                  disabled={_mailLoading}
                  autoComplete="current-password"
                />
              </div>
            </div>

            {/* E-posta İçeriği */}
            <div className="space-y-2">
              <div>
                <label htmlFor="mail-to" className="field-label">
                  Alıcı (virgülle ayır)
                </label>
                <input
                  id="mail-to"
                  type="email"
                  className="field-input"
                  placeholder="alici@example.com, baska@example.com"
                  value={_mailTo}
                  onChange={(e) => _setMailTo(e.target.value)}
                  disabled={_mailLoading}
                />
              </div>
              <div>
                <label htmlFor="mail-subject" className="field-label">
                  Konu
                </label>
                <input
                  id="mail-subject"
                  type="text"
                  className="field-input"
                  placeholder="E-posta konusu"
                  value={_mailSubject}
                  onChange={(e) => _setMailSubject(e.target.value)}
                  disabled={_mailLoading}
                />
              </div>
              <div>
                <label htmlFor="mail-body" className="field-label">
                  İçerik
                </label>
                <textarea
                  id="mail-body"
                  className="field-input font-mono text-xs min-h-[80px] resize-y"
                  placeholder="E-posta içeriği..."
                  value={_mailBody}
                  onChange={(e) => _setMailBody(e.target.value)}
                  disabled={_mailLoading}
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleMailSend}
              disabled={_mailLoading}
              className="btn-signal text-xs px-4 py-2 w-full"
            >
              {_mailLoading ? "Gönderiliyor…" : "E-posta Gönder"}
            </button>

            {/* Gelen Kutusu (IMAP) */}
            <div className="border-t border-white/[0.07] pt-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  className="field-input font-mono text-xs flex-1"
                  placeholder="Klasör (INBOX)"
                  value={_inboxFolder}
                  onChange={(e) => _setInboxFolder(e.target.value)}
                  disabled={_inboxLoading}
                  aria-label="IMAP klasörü"
                />
                <button
                  type="button"
                  onClick={() => void handleInboxLoad()}
                  disabled={_inboxLoading}
                  className="btn-ghost text-xs px-3 py-2 rounded-lg border border-white/[0.1] hover:bg-white/10 shrink-0"
                >
                  {_inboxLoading ? "Yükleniyor…" : "Gelen Kutusunu Getir"}
                </button>
              </div>
              {_inbox.length === 0 ? (
                <p className="mt-2 text-[11px] text-slate-500">
                  Yukarıdaki kullanıcı/şifre ile IMAP'e bağlanır, son 20 e-postayı listeler.
                </p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {_inbox.map((m) => (
                    <li key={m.uid} className="rounded-lg border border-white/[0.07] bg-ink-850 p-2.5">
                      <div className="text-xs font-medium text-slate-100">{m.subject || "(konusuz)"}</div>
                      <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                        {m.from} · {m.date}
                      </div>
                      {m.body_text && (
                        <p className="mt-1.5 line-clamp-3 text-[11px] text-slate-400">{m.body_text}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}


