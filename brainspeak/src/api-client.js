/**
 * Thin API, Capabilities Negotiation & Outbox Client for Web PWA, macOS WKWebView & Android Shell.
 * Preserves legacy `voxprep_api_base` -> `brainspeak_api_base` one-time migration (Hard Invariant #5).
 */

import { handleOfflineApiRequest } from "./offline-core.js";
import {
  broadcastSyncEvent,
  enqueueOutboxEntry,
  listPendingOutboxEntries,
  markOutboxSynced,
  runWithOutboxWebLock,
} from "./idb-outbox.js";

const API_BASE_STORAGE_KEY = "brainspeak_api_base";
const LEGACY_API_BASE_KEY = "voxprep_api_base";
const SILENT_MODE_KEY = "brainspeak_silent_commute";
let offlineFallbackActive = false;
let cachedCapabilities = null;

export function isOfflineFallbackActive() {
  return offlineFallbackActive;
}

export function getCachedCapabilities() {
  return cachedCapabilities;
}

export function isNativeAndroidShell() {
  return typeof window !== "undefined" && Boolean(window.BrainSpeakNative);
}

export function isStaticHostedOrigin() {
  if (typeof window === "undefined") return false;
  const host = (window.location?.hostname || "").toLowerCase();
  const proto = window.location?.protocol || "";
  return proto === "file:" || host === "appassets.androidplatform.net" || host.endsWith(".github.io");
}

export function getSilentCommuteMode() {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SILENT_MODE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setSilentCommuteMode(enabled) {
  const flag = Boolean(enabled);
  try {
    window.localStorage.setItem(SILENT_MODE_KEY, flag ? "1" : "0");
  } catch {
    // Ignore
  }
  broadcastSyncEvent("SILENT_MODE_CHANGED", { enabled: flag });
  return flag;
}

export function getApiBaseUrl() {
  if (typeof window === "undefined") return "";
  try {
    const saved = window.localStorage.getItem(API_BASE_STORAGE_KEY);
    if (saved && saved.trim()) {
      return saved.trim().replace(/\/+$/, "");
    }
    const legacy = window.localStorage.getItem(LEGACY_API_BASE_KEY);
    if (legacy && legacy.trim()) {
      const migrated = legacy.trim().replace(/\/+$/, "");
      window.localStorage.setItem(API_BASE_STORAGE_KEY, migrated);
      window.localStorage.removeItem(LEGACY_API_BASE_KEY);
      return migrated;
    }
  } catch {
    // Ignore storage restriction
  }
  return "";
}

export function validateApiBaseUrl(rawUrl) {
  const cleaned = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (!cleaned) return "";
  let parsed;
  try {
    parsed = new URL(cleaned);
  } catch {
    throw new Error("유효한 URL 형식이 아닙니다.");
  }
  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === "127.0.0.1" || host === "localhost";
  if (parsed.protocol === "https:") return `${parsed.protocol}//${parsed.host}`;
  if (parsed.protocol === "http:" && isLoopback) return `${parsed.protocol}//${parsed.host}`;
  throw new Error("보안 정책: 로컬(127.0.0.1/localhost) HTTP 또는 원격 HTTPS(Tailscale Serve 등)만 허용됩니다.");
}

export function setApiBaseUrl(url) {
  const validated = validateApiBaseUrl(url);
  try {
    if (!validated) {
      window.localStorage.removeItem(API_BASE_STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_API_BASE_KEY);
    } else {
      window.localStorage.setItem(API_BASE_STORAGE_KEY, validated);
      window.localStorage.removeItem(LEGACY_API_BASE_KEY);
    }
  } catch {
    // Ignore
  }
  return getApiBaseUrl();
}

export function buildApiUrl(path) {
  if (/^https?:\/\//i.test(path)) return path;
  return `${getApiBaseUrl()}${path}`;
}

function isNetworkError(err) {
  return err instanceof TypeError || /Failed to fetch|NetworkError|Load failed/i.test(String(err?.message || ""));
}

export async function apiJson(path, opts = {}, profileId = "owner_dogfooding") {
  const { headers: extraHeaders, ...restOpts } = opts;
  if (isStaticHostedOrigin() && !getApiBaseUrl()) {
    offlineFallbackActive = true;
    return handleOfflineApiRequest(path, opts);
  }
  try {
    const res = await fetch(buildApiUrl(path), {
      ...restOpts,
      headers: {
        "Content-Type": "application/json",
        "X-BrainSpeak-Profile": profileId,
        ...(extraHeaders || {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.detail || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    offlineFallbackActive = false;
    return data;
  } catch (err) {
    if (isNetworkError(err)) {
      offlineFallbackActive = true;
      return handleOfflineApiRequest(path, opts);
    }
    throw err;
  }
}

export async function apiForm(path, formData, profileId = "owner_dogfooding") {
  if (isStaticHostedOrigin() && !getApiBaseUrl()) {
    offlineFallbackActive = true;
    return handleOfflineApiRequest(path, { method: "POST", body: formData });
  }
  try {
    const res = await fetch(buildApiUrl(path), {
      method: "POST",
      headers: { "X-BrainSpeak-Profile": profileId },
      body: formData,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.detail || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    offlineFallbackActive = false;
    return data;
  } catch (err) {
    if (isNetworkError(err)) {
      offlineFallbackActive = true;
      return handleOfflineApiRequest(path, { method: "POST", body: formData });
    }
    throw err;
  }
}

export async function submitIdempotentFormWithOutbox({
  path,
  attemptId,
  fields = {},
  wavBlob = null,
  profileId = "owner_dogfooding",
}) {
  await enqueueOutboxEntry({ attemptId, path, profileId, fields, wavBlob });
  const fd = new FormData();
  fd.append("attempt_id", attemptId);
  fd.append("request_id", attemptId);
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined && v !== null) fd.append(k, String(v));
  }
  if (wavBlob) fd.append("audio", wavBlob, `${attemptId}.wav`);

  const data = await apiForm(path, fd, profileId);
  if (!offlineFallbackActive) {
    await markOutboxSynced(attemptId);
    broadcastSyncEvent("OUTBOX_FLUSHED", { attemptId });
  }
  return data;
}

export async function flushPendingOutbox(profileId = "owner_dogfooding") {
  if (isStaticHostedOrigin() && !getApiBaseUrl()) return 0;
  return runWithOutboxWebLock(async () => {
    const pending = await listPendingOutboxEntries();
    let synced = 0;
    for (const item of pending) {
      try {
        const fd = new FormData();
        fd.append("attempt_id", item.attempt_id);
        fd.append("request_id", item.attempt_id);
        for (const [k, v] of Object.entries(item.fields || {})) fd.append(k, String(v));
        if (item.wav_blob) fd.append("audio", item.wav_blob, `${item.attempt_id}.wav`);
        const res = await fetch(buildApiUrl(item.path), {
          method: "POST",
          headers: { "X-BrainSpeak-Profile": item.profile_id || profileId },
          body: fd,
        });
        if (res.ok) {
          await markOutboxSynced(item.attempt_id);
          synced += 1;
        } else if (res.status === 409) {
          // Only mark synced on verified idempotent duplicate; preserve original payload on unexpected conflict
          const body = await res.json().catch(() => ({}));
          if (body?.idempotent_replay === true || body?.duplicate_attempt === true) {
            await markOutboxSynced(item.attempt_id);
            synced += 1;
          }
        }
      } catch {
        break;
      }
    }
    if (synced > 0) broadcastSyncEvent("OUTBOX_FLUSHED", { count: synced });
    return synced;
  });
}

export async function negotiateCapabilities(profileId = "owner_dogfooding") {
  const cap = await apiJson("/api/v1/capabilities", {}, profileId);
  cachedCapabilities = cap;
  return cap;
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function $(id) {
  return document.getElementById(id);
}

let toastTimer = null;
let boundToastEl = null;

export function showToast(message, tone = "info", durationMs = 4000) {
  if (typeof document === "undefined") return;
  const el = $("bsToast");
  if (!el) return;
  if (boundToastEl !== el) {
    el.addEventListener("click", () => {
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = null;
      el.classList.add("hidden");
    });
    boundToastEl = el;
  }
  if (toastTimer) clearTimeout(toastTimer);
  el.textContent = String(message ?? "");
  el.classList.remove("hidden", "toast-good", "toast-warn", "toast-crit");
  if (tone === "good" || tone === "toast-good") el.classList.add("toast-good");
  else if (tone === "warn" || tone === "warning" || tone === "toast-warn") el.classList.add("toast-warn");
  else if (tone === "crit" || tone === "error" || tone === "danger" || tone === "toast-crit") el.classList.add("toast-crit");
  if (durationMs > 0) {
    toastTimer = setTimeout(() => {
      el.classList.add("hidden");
      toastTimer = null;
    }, durationMs);
  }
}
