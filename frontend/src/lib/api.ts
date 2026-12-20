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
