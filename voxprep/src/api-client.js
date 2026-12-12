/**
 * Thin API & Native Bridge Client for Web PWA, macOS WKWebView, and Android WebViewShell.
 */

import { handleOfflineApiRequest } from "./offline-core.js";

const API_BASE_STORAGE_KEY = "voxprep_api_base";
let offlineFallbackActive = false;

export function isOfflineFallbackActive() {
  return offlineFallbackActive;
}

export function isNativeAndroidShell() {
  return typeof window !== "undefined" && Boolean(window.VoxPrepNative);
}

export function isStaticHostedOrigin() {
  if (typeof window === "undefined") return false;
  const host = (window.location?.hostname || "").toLowerCase();
  const proto = window.location?.protocol || "";
  return proto === "file:" || host === "appassets.androidplatform.net" || host.endsWith(".github.io");
}

export function getApiBaseUrl() {
  if (typeof window === "undefined") return "";
  try {
    const saved = window.localStorage.getItem(API_BASE_STORAGE_KEY);
    if (saved && saved.trim()) {
      return saved.trim().replace(/\/+$/, "");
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
  if (parsed.protocol === "https:") {
    return `${parsed.protocol}//${parsed.host}`;
  }
  if (parsed.protocol === "http:" && isLoopback) {
    return `${parsed.protocol}//${parsed.host}`;
  }
  throw new Error("보안 정책: 로컬(127.0.0.1/localhost) HTTP 또는 원격 HTTPS(Tailscale Serve 등)만 허용됩니다.");
}

export function setApiBaseUrl(url) {
  const validated = validateApiBaseUrl(url);
  try {
    if (!validated) {
      window.localStorage.removeItem(API_BASE_STORAGE_KEY);
    } else {
      window.localStorage.setItem(API_BASE_STORAGE_KEY, validated);
    }
  } catch {
    // Ignore
  }
  return getApiBaseUrl();
}

export function buildApiUrl(path) {
  if (/^https?:\/\//i.test(path)) return path;
  const base = getApiBaseUrl();
  return `${base}${path}`;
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
        "X-VoxPrep-Profile": profileId,
        ...(extraHeaders || {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
    offlineFallbackActive = false;
    return data;
  } catch (err) {
    // Only fall back to local offline core on network/reachability errors, NEVER on HTTP 4xx/5xx server errors
    if (err instanceof TypeError || /Failed to fetch|NetworkError|Load failed/i.test(String(err?.message || ""))) {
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
      headers: { "X-VoxPrep-Profile": profileId },
      body: formData,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
    offlineFallbackActive = false;
    return data;
  } catch (err) {
    if (err instanceof TypeError || /Failed to fetch|NetworkError|Load failed/i.test(String(err?.message || ""))) {
      offlineFallbackActive = true;
      return handleOfflineApiRequest(path, { method: "POST", body: formData });
    }
    throw err;
  }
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
  const el = $("voxToast");
  if (!el) return;
  if (boundToastEl !== el) {
    el.addEventListener("click", () => {
      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      el.classList.add("hidden");
    });
    boundToastEl = el;
  }
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  el.textContent = String(message ?? "");
  el.classList.remove("hidden", "toast-good", "toast-warn", "toast-crit");
  if (tone === "good" || tone === "toast-good") {
    el.classList.add("toast-good");
  } else if (tone === "warn" || tone === "warning" || tone === "toast-warn") {
    el.classList.add("toast-warn");
  } else if (tone === "crit" || tone === "error" || tone === "danger" || tone === "toast-crit") {
    el.classList.add("toast-crit");
  }
  if (durationMs > 0) {
    toastTimer = setTimeout(() => {
      el.classList.add("hidden");
      toastTimer = null;
    }, durationMs);
  }
}
