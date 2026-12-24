import { invoke } from "@tauri-apps/api/core";
import { listen, type Event } from "@tauri-apps/api/event";

export type PermissionLevel = 1 | 2 | 3;

export interface PermissionRequest {
  id: string;
  /** Rust sends "level1" | "level2" | "level3". */
  level: string;
  action: string;
  description: string;
  payload?: Record<string, unknown>;
}

export interface PermissionResponse {
  requestId: string;
  approved: boolean;
}

export interface ScreenCaptureResult {
  imageBase64: string;
  width: number;
  height: number;
  timestamp: number;
}

export interface ActionResult {
  success: boolean;
  output?: string;
  error?: string;
  timestamp: number;
}

export interface SendMessageResponse {
  response: string;
  actions: Array<Record<string, unknown>>;
  screen_observation: Record<string, unknown> | null;
}

function parseLevel(s: string): PermissionLevel {
  if (s === "level2") return 2;
  if (s === "level3") return 3;
  return 1;
}

/**
 * Get the current permission level from the Rust core.
 * Rust returns "level1" | "level2" | "level3"; mapped to 1 | 2 | 3 here.
 */
export async function getPermissionLevel(): Promise<PermissionLevel> {
  const raw = await invoke<string>("get_permission_level");
  return parseLevel(raw);
}

/**
 * Set the current global permission level (1 | 2 | 3) in the Rust core.
 */
export async function setPermissionLevel(
  level: PermissionLevel
): Promise<PermissionLevel> {
  const raw = await invoke<string>("set_permission_level", {
    level: `level${level}`,
  });
  return parseLevel(raw);
}

/**
 * Request permission for an action. Rust returns a PermissionRequestPayload;
 * its `id` is empty when the action is already allowed at the current level.
 */
export async function requestPermission(
  action: string,
  description: string,
  payload: Record<string, unknown>,
  requiredLevel?: PermissionLevel
): Promise<PermissionRequest> {
  return invoke<PermissionRequest>("request_permission", {
    action,
    description,
    payload,
    requiredLevel: requiredLevel ? `level${requiredLevel}` : undefined,
  });
}

/**
 * Respond to a pending permission request (frontend calls this after user
 * clicks Approve/Deny in the modal).
 */
export async function respondToPermission(
  response: PermissionResponse
): Promise<boolean> {
  return invoke<boolean>("respond_to_permission", {
    requestId: response.requestId,
    approved: response.approved,
  });
}

interface CaptureScreenRustResponse {
  success: boolean;
  image_base64: string | null;
  error: string | null;
}

/**
 * Capture the current screen via the sidecar. Throws with the sidecar's
 * error message when capture fails (e.g. sidecar not connected).
 */
export async function captureScreen(): Promise<ScreenCaptureResult> {
  const resp = await invoke<CaptureScreenRustResponse>("capture_screen", {
    req: { quality: 80 },
  });
  if (!resp.success) {
    throw new Error(resp.error ?? "Ekran görüntüsü alınamadı");
  }
  return {
    imageBase64: resp.image_base64 ?? "",
    width: 0,
    height: 0,
    timestamp: Date.now(),
  };
}

/**
 * Send a chat message to the agent backend. Returns the full response
 * including agent text, planned actions, and screen observation.
 */
export async function sendMessage(
  message: string
): Promise<SendMessageResponse> {
  return invoke<SendMessageResponse>("send_message", { req: { message } });
}

interface ExecuteActionRustResponse {
  success: boolean;
  data: unknown;
  error: string | null;
  permission_request_id: string | null;
}

/**
 * Execute a raw action (click, type, hotkey, terminal, file op).
 */
export async function executeAction(
  actionType: string,
  payload: Record<string, unknown>
): Promise<ActionResult> {
  const resp = await invoke<ExecuteActionRustResponse>("execute_action", {
    req: { action: actionType, payload },
  });
  return {
    success: resp.success,
    output:
      resp.data === null || resp.data === undefined
        ? undefined
        : typeof resp.data === "string"
          ? resp.data
          : JSON.stringify(resp.data),
    error: resp.error ?? undefined,
    timestamp: Date.now(),
  };
}

/**
 * Subscribe to Tauri events emitted from the Rust core (sidecar connection
 * status, terminal output, task step updates, permission requests).
 * Returns an unlisten function.
 */
export async function onSidecarEvent(
  event: string,
  handler: (payload: unknown) => void
): Promise<() => void> {
  const unlisten = await listen<unknown>(event, (e: Event<unknown>) =>
    handler(e.payload)
  );
  return unlisten;
}

// --- Model settings (Rust `settings` module) ---

/** Saved model connection settings. The API key is never sent to the
 *  frontend — only `has_api_key` and a masked hint are exposed. */
export interface ModelSettings {
  base_url: string;
  model: string;
  has_api_key: boolean;
  api_key_hint: string;
  temperature: number;
  max_tokens: number;
  system_prompt: string;
}

export interface SaveModelSettingsInput {
  baseUrl: string;
  model: string;
  /** Omit to keep the stored key, pass "" to clear it. */
  apiKey?: string;
  temperature?: number;
  maxTokens?: number;
  systemPrompt?: string;
}

export interface TestConnectionResult {
  ok: boolean;
  message: string;
  models: string[];
}

/** Get the saved model connection settings from the Rust core. */
export async function getModelSettings(): Promise<ModelSettings> {
  return invoke<ModelSettings>("get_model_settings");
}

/** Save model connection settings (persisted by the Rust core). */
export async function saveModelSettings(
  input: SaveModelSettingsInput
): Promise<ModelSettings> {
  return invoke<ModelSettings>("set_model_settings", {
    req: {
      baseUrl: input.baseUrl,
      model: input.model,
      apiKey: input.apiKey ?? null,
      temperature: input.temperature ?? null,
      maxTokens: input.maxTokens ?? null,
      systemPrompt: input.systemPrompt ?? null,
    },
  });
}

// --- v0.2.0: sistem istatistikleri, dosya gezgini, ses, streaming ---

export interface SystemStats {
  ram_used_gb: number;
  ram_total_gb: number;
  ram_pct: number;
  cpu_pct: number;
  cpu_temp_c: number | null;
  gpu_temp_c: number | null;
  uptime_s: number;
}

/** Anlık sistem istatistikleri; hata olursa null (UI '—' gösterir). */
export async function getSystemStats(): Promise<SystemStats | null> {
  try {
    return await invoke<SystemStats>("get_system_stats");
  } catch {
    return null;
  }
}

export interface DirEntry {
  name: string;
  path: string;
  is_dir: boolean;
  size: number;
}

/** Ev dizini içindeki klasörü listeler (Rust tarafında kısıtlı). */
export async function listDirectory(path?: string): Promise<DirEntry[]> {
  return invoke<DirEntry[]>("list_directory", { path: path ?? null });
}

/** base64 ses verisini sidecar STT ile metne çevirir. */
export async function transcribeAudio(
  audioBase64: string,
  mime?: string
): Promise<string> {
  return invoke<string>("transcribe_audio", {
    audioBase64,
    mime: mime ?? null,
  });
}

/** Model streaming token olaylarına (`model-token`) abone olur. */
export async function onModelToken(
  handler: (token: string) => void
): Promise<() => void> {
  const unlisten = await listen<string>("model-token", (e: Event<string>) =>
    handler(e.payload)
  );
  return unlisten;
}

/** Test a model endpoint (GET {baseUrl}/models) without saving first.
 *  Empty fields fall back to the stored settings on the Rust side. */
export async function testModelConnection(input: {
  baseUrl?: string;
  apiKey?: string;
}): Promise<TestConnectionResult> {
  return invoke<TestConnectionResult>("test_model_connection", {
    req: {
      baseUrl: input.baseUrl ?? null,
      apiKey: input.apiKey ?? null,
    },
  });
}

// ---------------------------------------------------------------------------
// v0.3.0: PC kontrol — sistem gücü, işlem, uygulama, dosya, fare/klavye
// ---------------------------------------------------------------------------

export interface SystemPowerResult {
  success: boolean;
  error?: string;
}

export interface PowerAction {
  action: "shutdown" | "reboot" | "sleep" | "lock";
}

export async function systemPower(action: PowerAction): Promise<SystemPowerResult> {
  return invoke<SystemPowerResult>("system_power", { req: action });
}

export interface ProcessView {
  pid: number;
  name: string;
  cpu_pct: number;
  mem_pct: number;
}

export async function processList(): Promise<ProcessView[]> {
  return invoke<ProcessView[]>("process_list");
}

export interface ProcessKillResult {
  success: boolean;
  error?: string;
}

export interface KillRequest {
  pid: number;
  signal?: string;
}

export async function processKill(req: KillRequest): Promise<ProcessKillResult> {
  return invoke<ProcessKillResult>("process_kill", { req });
}

export interface LaunchAppResult {
  success: boolean;
  error?: string;
}

export async function launchApp(app: string): Promise<LaunchAppResult> {
  return invoke<LaunchAppResult>("launch_app", { req: { app } });
}

export interface OpenFileResult {
  success: boolean;
  error?: string;
}

export async function openFile(path: string): Promise<OpenFileResult> {
  return invoke<OpenFileResult>("open_file", { req: { path } });
}

export async function openVideo(path: string): Promise<OpenFileResult> {
  return invoke<OpenFileResult>("open_video", { req: { path } });
}

/// Fare hareketi (sidecar üzerinden, ydotool gerekli).
export async function inputMouseMove(x: number, y: number): Promise<ActionResult> {
  return executeAction("executor.mouse_move", { x, y });
}

/// Fare tıklaması (sidecar üzerinden, ydotool gerekli).
export async function inputMouseClick(
  x: number,
  y: number,
  button?: "left" | "right" | "middle"
): Promise<ActionResult> {
  return executeAction("executor.mouse_click", { x, y, button: button ?? "left" });
}

/// Yazı yazma (sidecar üzerinden, ydotool/wtype gerekli).
export async function inputKeyboardType(text: string): Promise<ActionResult> {
  return executeAction("executor.keyboard_type", { text });
}

/// Tek tuş basma (sidecar üzerinden, ydotool/wtype gerekli).
export async function inputKeyboardPress(key: string): Promise<ActionResult> {
  return executeAction("executor.keyboard_press", { key });
}

// ---------------------------------------------------------------------------
// v0.4.3: WiFi, bildirim ve sistem güncelleme
// ---------------------------------------------------------------------------

export interface WifiStatusResponse {
  enabled: boolean;
  ssid?: string;
}

export async function wifiStatus(): Promise<WifiStatusResponse> {
  return invoke<WifiStatusResponse>("wifi_status");
}

export interface WifiToggleRequest {
  enable: boolean;
}

export interface WifiToggleResponse {
  success: boolean;
  error?: string;
}

export async function wifiToggle(req: WifiToggleRequest): Promise<WifiToggleResponse> {
  return invoke<WifiToggleResponse>("wifi_toggle", { req });
}

export interface NotifyRequest {
  title: string;
  body?: string;
}

export interface NotifyResponse {
  success: boolean;
  error?: string;
}

export async function notify(req: NotifyRequest): Promise<NotifyResponse> {
  return invoke<NotifyResponse>("notify", { req });
}

export interface PackageUpdate {
  name: string;
  version: string;
  repo: string;
}

export interface SystemUpdatesResponse {
  updates: PackageUpdate[];
  count: number;
}

export async function systemUpdates(): Promise<SystemUpdatesResponse> {
  return invoke<SystemUpdatesResponse>("system_updates");
}

// ---------------------------------------------------------------------------
// v0.4.2: sistem bilgisi — disk, pil, ağ, ses, parlaklık
// ---------------------------------------------------------------------------

export interface DiskInfo {
  total_gb: number;
  used_gb: number;
  avail_gb: number;
  pct: number;
}

export interface BatteryInfo {
  present: boolean;
  percent: number | null;
  charging: boolean;
}

export interface NetInfo {
  interface: string;
  up: boolean;
  ip: string | null;
}

export interface SystemInfo {
  disk: DiskInfo;
  battery: BatteryInfo;
  network: NetInfo[];
}

/** Disk, pil, ağ bilgilerini döner. */
export async function getSystemInfo(): Promise<SystemInfo | null> {
  try {
    return await invoke<SystemInfo>("get_system_info");
  } catch {
    return null;
  }
}

export interface SetVolumeResponse {
  success: boolean;
  error?: string;
}

export interface SetVolumeRequest {
  volume: number;
}

export async function setVolume(req: SetVolumeRequest): Promise<SetVolumeResponse> {
  return invoke<SetVolumeResponse>("set_volume", { req });
}

export interface GetVolumeResponse {
  volume: number;
  muted: boolean;
}

export async function getVolume(): Promise<GetVolumeResponse> {
  return invoke<GetVolumeResponse>("get_volume");
}

export interface SetBrightnessResponse {
  success: boolean;
  error?: string;
}

export interface SetBrightnessRequest {
  percent: number;
}

export async function setBrightness(req: SetBrightnessRequest): Promise<SetBrightnessResponse> {
  return invoke<SetBrightnessResponse>("set_brightness", { req });
}

export interface GetBrightnessResponse {
  percent: number;
}

export async function getBrightness(): Promise<GetBrightnessResponse> {
  return invoke<GetBrightnessResponse>("get_brightness");
}

// ---------------------------------------------------------------------------
// v0.4.1: doğal dil komut ayrıştırıcı (konuşma + yazışma)
// ---------------------------------------------------------------------------

export interface ExecuteCommandResponse {
  action: string; // launch_app | install_dnf | install_flatpak | system_power | open_file | unknown
  params: Record<string, unknown>;
  confidence: number;
  original: string;
  message: string;
}

export interface ExecuteCommandRequest {
  text: string;
}

/** Türkçe doğal dil cümlesini PC kontrol eylemine dönüştürür.
 *  Gerçek eylemin frontend tarafından uygun API ile çağrılması gerekir. */
export async function executeCommand(req: ExecuteCommandRequest): Promise<ExecuteCommandResponse> {
  return invoke<ExecuteCommandResponse>("execute_command", { req });
}

// ---------------------------------------------------------------------------
// v0.4.0: paket / uygulama yükleme (DNF, Flatpak/Flathub, RPM, GitHub clon)
// Sidecar'daki pkg.* eylemleri execute_action üzerinden yürütülür.
// install_dnf / install_rpm sudo (level 3), install_flatpak level 2,
// clone_github level 1 gerektirir. Sidecar dry_run=False iken gerçek
// sistem mutasyonu yapar; aksi halde sadece simüle eder.
// ---------------------------------------------------------------------------

export interface InstallResult {
  ok: boolean;
  method: "dnf" | "flatpak" | "rpm" | "git";
  target: string;
  detail: string;
  error?: string;
}

function parseInstallOutput(output: string | undefined): {
  detail: string;
  error?: string;
} {
  let detail = "";
  let error: string | undefined;
  if (output) {
    try {
      const parsed = JSON.parse(output);
      detail = typeof parsed.detail === "string" ? parsed.detail : "";
      if (typeof parsed.error === "string" && parsed.error) error = parsed.error;
    } catch {
      detail = output;
    }
  }
  return { detail, error };
}

async function installPkg(
  action: string,
  method: InstallResult["method"],
  payload: Record<string, unknown>
): Promise<InstallResult> {
  const res = await executeAction(action, payload);
  const { detail, error } = parseInstallOutput(res.output);
  return {
    ok: res.success,
    method,
    target: String(
      payload.package ?? payload.rpm_path ?? payload.repo_url ?? ""
    ),
    detail,
    error: error ?? (res.success ? undefined : res.error),
  };
}

/** DNF ile paket kur (sudo gerektirir). */
export async function installDnf(package_: string): Promise<InstallResult> {
  return installPkg("pkg.install_dnf", "dnf", { package: package_ });
}

/** Flatpak/Flathub'dan paket kur. */
export async function installFlatpak(
  package_: string,
  remote = "flathub"
): Promise<InstallResult> {
  return installPkg("pkg.install_flatpak", "flatpak", {
    package: package_,
    remote,
  });
}

/** Yerel .rpm dosyasını dnf localinstall ile kur (sudo gerektirir). */
export async function installRpm(rpmPath: string): Promise<InstallResult> {
  return installPkg("pkg.install_rpm", "rpm", { rpm_path: rpmPath });
}

/** GitHub deposunu klonla. */
export async function cloneGithub(
  repoUrl: string,
  dest?: string
): Promise<InstallResult> {
  return installPkg("pkg.clone_github", "git", {
    repo_url: repoUrl,
    ...(dest ? { dest } : {}),
  });
}

// ---------------------------------------------------------------------------
// v0.4.4: 30 yeni özellik — API wrapperları
// ---------------------------------------------------------------------------

export interface WifiNetwork {
  ssid: string;
  signal: number;
  security: string;
  active: boolean;
}

export interface WifiNetworksResponse {
  networks: WifiNetwork[];
}

export async function wifiNetworks(): Promise<WifiNetworksResponse> {
  return invoke<WifiNetworksResponse>("wifi_networks");
}

export interface BluetoothStatusResponse {
  powered: boolean;
  discoverable: boolean;
}

export async function bluetoothStatus(): Promise<BluetoothStatusResponse> {
  return invoke<BluetoothStatusResponse>("bluetooth_status");
}

export interface BluetoothToggleRequest {
  enable: boolean;
}

export interface BluetoothToggleResponse {
  success: boolean;
  error?: string;
}

export async function bluetoothToggle(
  req: BluetoothToggleRequest
): Promise<BluetoothToggleResponse> {
  return invoke<BluetoothToggleResponse>("bluetooth_toggle", { req });
}

export interface BluetoothDevice {
  mac: string;
  name: string;
  paired: boolean;
  connected: boolean;
}

export interface BluetoothDevicesResponse {
  devices: BluetoothDevice[];
}

export async function bluetoothDevices(): Promise<BluetoothDevicesResponse> {
  return invoke<BluetoothDevicesResponse>("bluetooth_devices");
}

export interface AudioSink {
  index: number;
  name: string;
  state: string;
}

export interface AudioSinksResponse {
  sinks: AudioSink[];
}

export async function audioSinks(): Promise<AudioSinksResponse> {
  return invoke<AudioSinksResponse>("audio_sinks");
}

export interface SetDefaultSinkRequest {
  sinkIndex: number;
}

export interface SetDefaultSinkResponse {
  success: boolean;
  error?: string;
}

export async function audioSetDefaultSink(
  req: SetDefaultSinkRequest
): Promise<SetDefaultSinkResponse> {
  return invoke<SetDefaultSinkResponse>("audio_set_default_sink", { req });
}

export interface AudioSource {
  index: number;
  name: string;
  state: string;
}

export interface AudioSourcesResponse {
  sources: AudioSource[];
}

export async function audioSources(): Promise<AudioSourcesResponse> {
  return invoke<AudioSourcesResponse>("audio_sources");
}

export interface SetDefaultSourceRequest {
  sourceIndex: number;
}

export interface SetDefaultSourceResponse {
  success: boolean;
  error?: string;
}

export async function audioSetDefaultSource(
  req: SetDefaultSourceRequest
): Promise<SetDefaultSourceResponse> {
  return invoke<SetDefaultSourceResponse>("audio_set_default_source", { req });
}

export interface AudioVolumeSinkRequest {
  sinkIndex: number;
  volume: number;
}

export interface AudioVolumeSinkResponse {
  success: boolean;
  error?: string;
}

export async function audioVolumeSink(
  req: AudioVolumeSinkRequest
): Promise<AudioVolumeSinkResponse> {
  return invoke<AudioVolumeSinkResponse>("audio_volume_sink", { req });
}

export interface DisplayResolution {
  width: number;
  height: number;
  refresh: number;
  current: boolean;
}

export interface DisplayResolutionsResponse {
  resolutions: DisplayResolution[];
}

export async function displayResolutions(): Promise<DisplayResolutionsResponse> {
  return invoke<DisplayResolutionsResponse>("display_resolutions");
}

export interface SetResolutionRequest {
  display: string;
  width: number;
  height: number;
}

export interface SetResolutionResponse {
  success: boolean;
  error?: string;
}

export async function displaySetResolution(
  req: SetResolutionRequest
): Promise<SetResolutionResponse> {
  return invoke<SetResolutionResponse>("display_set_resolution", { req });
}

export interface DisplayOrientationsResponse {
  orientations: string[];
}

export async function displayOrientations(): Promise<DisplayOrientationsResponse> {
  return invoke<DisplayOrientationsResponse>("display_orientations");
}

export interface SetOrientationRequest {
  display: string;
  orientation: string;
}

export interface SetOrientationResponse {
  success: boolean;
  error?: string;
}

export async function displaySetOrientation(
  req: SetOrientationRequest
): Promise<SetOrientationResponse> {
  return invoke<SetOrientationResponse>("display_set_orientation", { req });
}

export interface ScreenLockTimeoutResponse {
  seconds: number;
}

export async function screenLockTimeout(): Promise<ScreenLockTimeoutResponse> {
  return invoke<ScreenLockTimeoutResponse>("screen_lock_timeout");
}

export interface SetScreenLockTimeoutRequest {
  seconds: number;
}

export interface SetScreenLockTimeoutResponse {
  success: boolean;
  error?: string;
}

export async function setScreenLockTimeout(
  req: SetScreenLockTimeoutRequest
): Promise<SetScreenLockTimeoutResponse> {
  return invoke<SetScreenLockTimeoutResponse>("set_screen_lock_timeout", { req });
}

export interface UserAccount {
  username: string;
  uid: number;
  shell: string;
}

export interface UserListResponse {
  users: UserAccount[];
}

export async function userList(): Promise<UserListResponse> {
  return invoke<UserListResponse>("user_list");
}

export interface UserAddRequest {
  username: string;
}

export interface UserAddResponse {
  success: boolean;
  error?: string;
}

export async function userAdd(req: UserAddRequest): Promise<UserAddResponse> {
  return invoke<UserAddResponse>("user_add", { req });
}

export interface UserSetPasswordRequest {
  username: string;
  password: string;
}

export interface UserSetPasswordResponse {
  success: boolean;
  error?: string;
}

export async function userSetPassword(
  req: UserSetPasswordRequest
): Promise<UserSetPasswordResponse> {
  return invoke<UserSetPasswordResponse>("user_set_password", { req });
}

export interface FirewallStatusResponse {
  enabled: boolean;
  state: string;
}

export async function firewallStatus(): Promise<FirewallStatusResponse> {
  return invoke<FirewallStatusResponse>("firewall_status");
}

export interface FirewallToggleRequest {
  enable: boolean;
}

export interface FirewallToggleResponse {
  success: boolean;
  error?: string;
}

export async function firewallToggle(
  req: FirewallToggleRequest
): Promise<FirewallToggleResponse> {
  return invoke<FirewallToggleResponse>("firewall_toggle", { req });
}

export interface ServiceView {
  name: string;
  state: string;
}

export interface ServiceListResponse {
  services: ServiceView[];
}

export async function serviceList(): Promise<ServiceListResponse> {
  return invoke<ServiceListResponse>("service_list");
}

export interface ServiceStartRequest {
  name: string;
}

export interface ServiceStartResponse {
  success: boolean;
  error?: string;
}

export async function serviceStart(req: ServiceStartRequest): Promise<ServiceStartResponse> {
  return invoke<ServiceStartResponse>("service_start", { req });
}

export interface ServiceStopRequest {
  name: string;
}

export interface ServiceStopResponse {
  success: boolean;
  error?: string;
}

export async function serviceStop(req: ServiceStopRequest): Promise<ServiceStopResponse> {
  return invoke<ServiceStopResponse>("service_stop", { req });
}

export interface StartupApp {
  name: string;
  command: string;
}

export interface StartupAppsResponse {
  apps: StartupApp[];
}

export async function startupApps(): Promise<StartupAppsResponse> {
  return invoke<StartupAppsResponse>("startup_apps");
}

export interface PrinterView {
  name: string;
  state: string;
}

export interface PrinterListResponse {
  printers: PrinterView[];
}

export async function printerList(): Promise<PrinterListResponse> {
  return invoke<PrinterListResponse>("printer_list");
}

export interface PrinterAddRequest {
  name: string;
  deviceUri: string;
}

export interface PrinterAddResponse {
  success: boolean;
  error?: string;
}

export async function printerAdd(req: PrinterAddRequest): Promise<PrinterAddResponse> {
  return invoke<PrinterAddResponse>("printer_add", { req });
}

export interface PrinterTestRequest {
  name: string;
}

export interface PrinterTestResponse {
  success: boolean;
  error?: string;
}

export async function printerTest(req: PrinterTestRequest): Promise<PrinterTestResponse> {
  return invoke<PrinterTestResponse>("printer_test", { req });
}

export interface CacheCleanResponse {
  freedMb: number;
  message: string;
}

export async function cacheClean(): Promise<CacheCleanResponse> {
  return invoke<CacheCleanResponse>("cache_clean");
}

export interface TrashEmptyResponse {
  success: boolean;
  error?: string;
}

export async function trashEmpty(): Promise<TrashEmptyResponse> {
  return invoke<TrashEmptyResponse>("trash_empty");
}

export interface SystemLogEntry {
  timestamp: string;
  message: string;
}

export interface SystemLogsResponse {
  logs: SystemLogEntry[];
}

export async function systemLogs(): Promise<SystemLogsResponse> {
  return invoke<SystemLogsResponse>("system_logs");
}

// ---------------------------------------------------------------------------
// v0.5.0: bot (sidecar) yaşam döngüsü + grup sohbeti
// ---------------------------------------------------------------------------

/** Base URL boş bırakılırsa Rust tarafında kullanılan varsayılan yerel Ollama. */
export const DEFAULT_BASE_URL = "http://127.0.0.1:11434/v1";

export interface BotStatusResponse {
  running: boolean;
}

export interface BotActionResponse {
  success: boolean;
  running: boolean;
  error?: string;
}

/** Python sidecar botunu başlatır (zaten çalışıyorsa dokunmaz). */
export async function botStart(): Promise<BotActionResponse> {
  return invoke<BotActionResponse>("bot_start");
}

/** Bu uygulama tarafından başlatılmış botu durdurur. */
export async function botStop(): Promise<BotActionResponse> {
  return invoke<BotActionResponse>("bot_stop");
}

/** Botun (sidecar) çalışıp çalışmadığını döner. */
export async function botStatus(): Promise<BotStatusResponse> {
  return invoke<BotStatusResponse>("bot_status");
}

export interface ChatWithRequest {
  /** Boş bırakılırsa varsayılan yerel Ollama (127.0.0.1:11434/v1) kullanılır. */
  baseUrl?: string;
  model: string;
  apiKey?: string;
  message: string;
  systemPrompt?: string;
}

/** Tek bir OpenAI-uyumlu endpoint'e tek seferlik mesaj gönderir (grup sohbeti üyesi). */
export async function chatWith(req: ChatWithRequest): Promise<string> {
  return invoke<string>("chat_with", {
    req: {
      baseUrl: req.baseUrl ?? null,
      model: req.model,
      apiKey: req.apiKey ?? null,
      message: req.message,
      systemPrompt: req.systemPrompt ?? null,
    },
  });
}

// ---------------------------------------------------------------------------
// v0.5.1: MCP (Model Context Protocol) + Dahili Tarayıcı + Sistem Özeti
// ---------------------------------------------------------------------------

export interface McpServerConfig {
  name: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
  enabled: boolean;
}

export interface McpConfigResponse {
  servers: McpServerConfig[];
}

export interface McpActionResponse {
  success: boolean;
  error?: string;
}

/** MCP sunucularını listeler. */
export async function mcpList(): Promise<McpConfigResponse> {
  return invoke<McpConfigResponse>("mcp_list");
}

/** MCP sunucusu ekler/günceller. */
export async function mcpAdd(server: McpServerConfig): Promise<McpActionResponse> {
  return invoke<McpActionResponse>("mcp_add", { server });
}

/** MCP sunucusunu siler. */
export async function mcpRemove(name: string): Promise<McpActionResponse> {
  return invoke<McpActionResponse>("mcp_remove", { req: { name } });
}

/** MCP sunucusunu başlatır/bağlar. */
export async function mcpConnect(name: string): Promise<McpActionResponse> {
  return invoke<McpActionResponse>("mcp_connect", { req: { name } });
}

/** Sistem özeti (tüm önemli metrikler tek seferde). */
export interface SystemSummary {
  version: string;
  uptime_seconds: number;
  cpu_pct: number;
  ram_pct: number;
  ram_used_gb: number;
  ram_total_gb: number;
  disk_pct: number;
  disk_free_gb: number;
  disk_total_gb: number;
  gpu_temp_c: number | null;
  battery_pct: number | null;
  network_up: boolean;
  primary_ip: string | null;
  bot_running: boolean;
  mcp_servers: number;
  mcp_connected: number;
}

export async function getSystemSummary(): Promise<SystemSummary> {
  return invoke<SystemSummary>("get_system_summary");
}

/** Dahili tarayıcı için URL açma. */
export interface BrowserNavigateRequest {
  url: string;
}

export interface BrowserNavigateResponse {
  success: boolean;
  error?: string;
}

export async function browserNavigate(req: BrowserNavigateRequest): Promise<BrowserNavigateResponse> {
  return invoke<BrowserNavigateResponse>("browser_navigate", { req });
}

/** Dahili tarayıcı - sayfa kaynağını al. */
export interface BrowserContentResponse {
  success: boolean;
  html?: string;
  title?: string;
  error?: string;
}

export async function browserGetContent(): Promise<BrowserContentResponse> {
  return invoke<BrowserContentResponse>("browser_get_content");
}

// ---------------------------------------------------------------------------
// v0.5.1: Plugin/Extension Sistemi
// ---------------------------------------------------------------------------

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  entrypointRust?: string;
  entrypointJs?: string;
  permissions: string[];
  minAppVersion?: string;
  homepage?: string;
  repository?: string;
}

export interface LoadedPlugin {
  manifest: PluginManifest;
  enabled: boolean;
  loadedAt: number;
  rustLoaded: boolean;
  jsLoaded: boolean;
  error?: string;
}

export interface PluginActionResponse {
  success: boolean;
  error?: string;
}

export interface InstallPluginRequest {
  manifest: PluginManifest;
  rustLibBase64?: string;
  jsFileBase64?: string;
  jsFilename?: string;
}

export async function pluginList(): Promise<LoadedPlugin[]> {
  return invoke<LoadedPlugin[]>("plugin_list");
}

export async function pluginEnable(pluginId: string, enable: boolean): Promise<PluginActionResponse> {
  return invoke<PluginActionResponse>("plugin_enable", { pluginId, enable });
}

export async function pluginInstall(req: InstallPluginRequest): Promise<PluginActionResponse> {
  return invoke<PluginActionResponse>("plugin_install", { req });
}

export async function pluginUninstall(pluginId: string): Promise<PluginActionResponse> {
  return invoke<PluginActionResponse>("plugin_uninstall", { pluginId });
}

export async function pluginReload(pluginId: string): Promise<PluginActionResponse> {
  return invoke<PluginActionResponse>("plugin_reload", { pluginId });
}

// ---------------------------------------------------------------------------
// v0.5.2: Genişletilmiş PC Kontrolü — Bluetooth, USB, Sleep/WOL, Cron, Mail
// ---------------------------------------------------------------------------

// Bluetooth
export interface BluetoothScanDevice {
  mac: string;
  name: string;
  paired: boolean;
  connected: boolean;
  rssi?: number;
}

export interface BluetoothScanResponse {
  devices: BluetoothScanDevice[];
}

export async function bluetoothScan(): Promise<BluetoothScanResponse> {
  return invoke<BluetoothScanResponse>("bluetooth_scan");
}

export interface BluetoothConnectRequest {
  mac: string;
}

export interface BluetoothActionResponse {
  success: boolean;
  error?: string;
}

export async function bluetoothConnect(mac: string): Promise<BluetoothActionResponse> {
  return invoke<BluetoothActionResponse>("bluetooth_connect", { req: { mac } });
}

export async function bluetoothDisconnect(mac: string): Promise<BluetoothActionResponse> {
  return invoke<BluetoothActionResponse>("bluetooth_disconnect", { req: { mac } });
}

export async function bluetoothPair(mac: string): Promise<BluetoothActionResponse> {
  return invoke<BluetoothActionResponse>("bluetooth_pair", { req: { mac } });
}

export async function bluetoothUnpair(mac: string): Promise<BluetoothActionResponse> {
  return invoke<BluetoothActionResponse>("bluetooth_unpair", { req: { mac } });
}

// USB Write / Flash
export interface UsbWriteRequest {
  sourcePath: string;
  targetDevice: string;
}

export interface UsbWriteResponse {
  success: boolean;
  error?: string;
  bytesWritten?: number;
}

export async function usbWrite(req: UsbWriteRequest): Promise<UsbWriteResponse> {
  return invoke<UsbWriteResponse>("usb_write", { req });
}

// Sleep Inhibit / Wake-on-LAN
export interface SleepInhibitResponse {
  success: boolean;
  inhibitorFd?: number;
  error?: string;
}

export async function sleepInhibitStart(reason?: string): Promise<SleepInhibitResponse> {
  return invoke<SleepInhibitResponse>("sleep_inhibit_start", { reason });
}

export async function sleepInhibitStop(): Promise<SleepInhibitResponse> {
  return invoke<SleepInhibitResponse>("sleep_inhibit_stop");
}

export interface WakeOnLanRequest {
  mac: string;
  ip?: string;
  port?: number;
}

export interface WakeOnLanResponse {
  success: boolean;
  error?: string;
}

export async function wakeOnLan(req: WakeOnLanRequest): Promise<WakeOnLanResponse> {
  return invoke<WakeOnLanResponse>("wake_on_lan", { req });
}

// Timer / Cron (systemd timers)
export interface TimerJob {
  name: string;
  active: boolean;
  lastTrigger?: string;
  nextTrigger?: string;
  unit: string;
}

export interface TimerListResponse {
  timers: TimerJob[];
}

export async function timerList(): Promise<TimerListResponse> {
  return invoke<TimerListResponse>("timer_list");
}

export interface TimerActionRequest {
  name: string;
}

export interface TimerActionResponse {
  success: boolean;
  error?: string;
}

export async function timerStart(name: string): Promise<TimerActionResponse> {
  return invoke<TimerActionResponse>("timer_start", { req: { name } });
}

export async function timerStop(name: string): Promise<TimerActionResponse> {
  return invoke<TimerActionResponse>("timer_stop", { req: { name } });
}

export interface TimerCreateRequest {
  name: string;
  command: string;
  schedule: string;
  description?: string;
}

export interface TimerCreateResponse {
  success: boolean;
  error?: string;
}

export async function timerCreate(req: TimerCreateRequest): Promise<TimerCreateResponse> {
  return invoke<TimerCreateResponse>("timer_create", { req });
}

// Mail (SMTP/IMAP)
export interface MailConfig {
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
  username: string;
  password: string;
  useTls: boolean;
}

export interface MailListRequest {
  config: MailConfig;
  folder?: string;
  limit?: number;
}

export interface MailMessageItem {
  uid: number;
  from: string;
  to: string[];
  subject: string;
  date: string;
  body_text: string;
  body_html?: string;
  flags: string[];
}

export interface MailListResponse {
  messages: MailMessageItem[];
  total: number;
}

export async function mailList(req: MailListRequest): Promise<MailListResponse> {
  return invoke<MailListResponse>("mail_list", { req });
}

// Hızlı erişim
export interface OpenUrlResponse {
  success: boolean;
  error?: string;
}

export async function openUrl(url: string): Promise<OpenUrlResponse> {
  return invoke<OpenUrlResponse>("open_url", { url });
}

export interface DownloadItem {
  name: string;
  path: string;
  size: number;
  modified_secs: number;
}

export async function listDownloads(limit = 20): Promise<DownloadItem[]> {
  return invoke<DownloadItem[]>("list_downloads", { limit });
}

export interface UptimeInfo {
  uptime_secs: number;
  uptime_human: string;
}

export async function getUptime(): Promise<UptimeInfo> {
  return invoke<UptimeInfo>("get_uptime");
}

/** Canlı ekran akışı başlatır. Rust tarafı her karede "screen_frame" event'i yayınlar. */
export interface StartScreenStreamRequest {
  quality?: number;
  fps?: number;
}

export interface StartScreenStreamResponse {
  success: boolean;
  error?: string;
  fps: number;
}

export async function startScreenStream(
  req?: StartScreenStreamRequest
): Promise<StartScreenStreamResponse> {
  return invoke<StartScreenStreamResponse>("start_screen_stream", { req: req ?? {} });
}

export async function stopScreenStream(): Promise<StartScreenStreamResponse> {
  return invoke<StartScreenStreamResponse>("stop_screen_stream");
}

/** Canlı ekran karelerine abone olur. */
export interface ScreenFrame {
  image_b64: string;
  ts: number;
}

export async function onScreenFrame(
  handler: (frame: ScreenFrame) => void
): Promise<() => void> {
  const unlisten = await listen<ScreenFrame>("screen_frame", (e: Event<ScreenFrame>) =>
    handler(e.payload)
  );
  return unlisten;
}

// --- Apple Takvim ve Rehber (iCloud CalDAV/CardDAV) ---

export interface AppleConfig {
  appleId: string;
  appPassword: string;
  service: "calendar" | "contacts";
}

export interface AppleCalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  location?: string;
  calendar: string;
}

export interface AppleCalendarResponse {
  events: AppleCalendarEvent[];
  error?: string;
}

export async function appleCalendar(config: AppleConfig): Promise<AppleCalendarResponse> {
  return invoke<AppleCalendarResponse>("apple_calendar", { req: { config } });
}

export interface AppleContact {
  id: string;
  firstName: string;
  lastName: string;
  emails: string[];
  phones: string[];
}

export interface AppleContactsResponse {
  contacts: AppleContact[];
  error?: string;
}

export async function appleContacts(config: AppleConfig): Promise<AppleContactsResponse> {
  return invoke<AppleContactsResponse>("apple_contacts", { req: { config } });
}

// --- OpenSky / Freefall: yerleşik komutlar + güvenlik kapısı ---

export interface BuiltinCommandRequest {
  command: string;
}

export interface BuiltinCommandResponse {
  success: boolean;
  message: string;
  requiresConfirmation: boolean;
  confirmationId?: string;
}

export async function builtinCommand(
  req: BuiltinCommandRequest
): Promise<BuiltinCommandResponse> {
  return invoke<BuiltinCommandResponse>("builtin_command", { req });
}

export interface ConfirmActionRequest {
  confirmationId: string;
  allow: boolean;
}

export interface ConfirmActionResponse {
  success: boolean;
  message: string;
}

export async function confirmAction(
  req: ConfirmActionRequest
): Promise<ConfirmActionResponse> {
  return invoke<ConfirmActionResponse>("confirm_action", { req });
}

export interface MailSendRequest {
  config: MailConfig;
  to: string[];
  subject: string;
  body: string;
  html?: boolean;
}

export interface MailSendResponse {
  success: boolean;
  error?: string;
}

export async function mailSend(req: MailSendRequest): Promise<MailSendResponse> {
  return invoke<MailSendResponse>("mail_send", { req });
}

// BrowserTab fonksiyonları geçici olarak devre dışı
// export async function browserTabList(): Promise<BrowserTabsResponse> { ... }
// export async function browserTabCreate(req: BrowserTabCreateRequest): Promise<BrowserTabCreateResponse> { ... }
// export async function browserTabClose(id: string): Promise<BrowserTabCloseResponse> { ... }
// export async function browserTabFocus(id: string): Promise<BrowserTabCloseResponse> { ... }
