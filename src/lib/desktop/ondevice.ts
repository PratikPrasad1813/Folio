"use client";

/**
 * Folio AI on this computer: the desktop app's commands for downloading, starting and stopping the on-device models
 * (see src-tauri/src/ondevice). Every function says what went wrong in plain words.
 */
import { invoke } from "@tauri-apps/api/core";
import { AIRequestError } from "@/lib/folio-ai/errors";
import type { OnDeviceProviderId } from "@/lib/folio-ai/provider-catalog";

export interface OnDeviceModelStatus {
  id: OnDeviceProviderId;
  label: string;
  installed: boolean;
  /** False while this version of Folio does not yet know the exact files for this computer. */
  ready: boolean;
  vision: boolean;
  contextSize: number;
  minRamGb: number;
  /** Bytes still to download (the engine too, when it is missing). */
  downloadBytes: number;
  /** Set when this computer is probably too small for the model. */
  tooSmall: string | null;
}

export interface OnDeviceStatus {
  device: { os: string; arch: string; platform: string | null; ramGb: number; cpuCores: number; freeDiskGb: number | null };
  supported: boolean;
  engineInstalled: boolean;
  installing: boolean;
  runningModel: OnDeviceProviderId | null;
  models: OnDeviceModelStatus[];
}

export interface OnDeviceProgress {
  stage: "idle" | "downloading" | "checking" | "unpacking" | "done" | "error" | "cancelled";
  modelId: string | null;
  item: string;
  doneBytes: number;
  totalBytes: number;
  message: string | null;
}

export interface OnDeviceEngine {
  /** Ends in "/v1". */
  baseUrl: string;
  /** The password of this run of the engine. */
  apiKey: string;
  model: OnDeviceProviderId;
}

/** The desktop app's own sentences are already plain English; they are passed on as they are, as an error Folio wrote. */
function plain(error: unknown): Error {
  if (error instanceof AIRequestError) return error;
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return new AIRequestError(message.trim() || "Folio AI on this computer is not available right now. Try again.", 503, "on_device_unavailable");
}

async function ask<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw plain(error);
  }
}

export const onDeviceStatus = () => ask<OnDeviceStatus>("ondevice_status");
export const onDeviceInstall = (modelId: OnDeviceProviderId) => ask<void>("ondevice_install", { modelId });
export const onDeviceProgress = () => ask<OnDeviceProgress>("ondevice_progress");
export const onDeviceCancel = () => ask<void>("ondevice_cancel");
export const onDeviceRemove = (modelId?: OnDeviceProviderId) => ask<void>("ondevice_remove", { modelId: modelId ?? null });
export const onDeviceStop = () => ask<void>("ondevice_stop");

/** Starts the model if it is not running and says how to reach it. */
export async function onDeviceStart(modelId: OnDeviceProviderId): Promise<OnDeviceEngine> {
  const started = await ask<{ baseUrl: string; apiKey: string; model: string }>("ondevice_start", { modelId });
  return { baseUrl: started.baseUrl, apiKey: started.apiKey, model: modelId };
}

/** The words of a PDF, read inside the app, for a model that cannot open PDF files. `data` is the file as base64. */
export const onDevicePdfText = (data: string) => ask<{ text: string; pages: number; cut: boolean }>("ondevice_pdf_text", { data });

/** "3.1 GB", "800 MB". */
export function readableSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`;
}
