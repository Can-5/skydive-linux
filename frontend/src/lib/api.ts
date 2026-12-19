import { invoke } from "@tauri-apps/api/core";
import { listen, type Event } from "@tauri-apps/api/event";

export type PermissionLevel = 1 | 2 | 3;

export interface PermissionRequest {
  id: string;
  level: PermissionLevel;
  command: string;
  description: string;
  timestamp: number;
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

/**
 * Get the current permission level from the Rust core.
 */
export async function getPermissionLevel(): Promise<PermissionLevel> {
  return invoke<PermissionLevel>("get_permission_level");
}

/**
 * Request permission for a level-3 action. Returns true if approved.
 */
export async function requestPermission(
  request: PermissionRequest
): Promise<boolean> {
  return invoke<boolean>("request_permission", { request });
}

/**
 * Respond to a pending permission request (frontend calls this after user
 * clicks Approve/Deny in the modal).
 */
export async function respondToPermission(
  response: PermissionResponse
): Promise<void> {
  return invoke("respond_to_permission", { response });
}

/**
 * Capture the current screen via ScreenCast portal.
 */
export async function captureScreen(): Promise<ScreenCaptureResult> {
  return invoke<ScreenCaptureResult>("capture_screen");
}

/**
 * Send a chat message to the agent backend. Returns the full response
 * including agent text, planned actions, and screen observation.
 */
export async function sendMessage(
  message: string
): Promise<SendMessageResponse> {
  return invoke<SendMessageResponse>("send_message", { message });
}

/**
 * Execute a raw action (click, type, hotkey, terminal, file op).
 */
export async function executeAction(
  actionType: string,
  payload: Record<string, unknown>
): Promise<ActionResult> {
  return invoke<ActionResult>("execute_action", { actionType, payload });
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
