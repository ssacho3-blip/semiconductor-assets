/**
 * Thin API, Capabilities Negotiation & Outbox Client for Web PWA, macOS WKWebView & Android Shell.
 * Preserves legacy `voxprep_api_base` -> `brainspeak_api_base` one-time migration (Hard Invariant #5).
 */

import { IS_CUSTOMER_EDITION, STUDIO_TAILSCALE_URL } from "./edition-config.js";
import { handleOfflineApiRequest } from "./offline-core.js";
import { loadOfflineCorpusPack, tryHandleOfflineV4Route } from "./offline-v4-router.js";
import { mirrorPersonalCardsReadThrough, mirrorScriptsReadThrough } from "./v4-migration.js";
import { mirrorProfileReadThrough } from "./v4-sync-backup.js";
import {
  broadcastSyncEvent,
  enqueueOutboxEntry,
  listPendingOutboxEntries,
  markOutboxSynced,
  runWithOutboxWebLock,
} from "./idb-outbox.js";

const API_BASE_STORAGE_KEY = "brainspeak_api_base";
const API_TOKEN_STORAGE_KEY = "brainspeak_api_token";
const LEGACY_API_BASE_KEY = "voxprep_api_base";
const SILENT_MODE_KEY = "brainspeak_silent_commute";
let offlineFallbackActive = false;
let offlineCircuitUntilMs = 0;
let cachedCapabilities = null;
let inMemorySilentMode = null;
let profileMirrorGen = 0;
const OFFLINE_CIRCUIT_TTL_MS = 45000;
export function bumpProfileMirrorGen() { profileMirrorGen += 1; return profileMirrorGen; }
export function resetOfflineCircuit() { offlineCircuitUntilMs = 0; offlineFallbackActive = false; }
const isOfflineExamPath = (p) => /^\/api\/v1\/exams\/off-sess-/.test(String(p || ""));
const isOnlineExamPath = (p) => /^\/api\/v1\/exams\/vp-/.test(String(p || ""));
const isCircuitOpenFor = (p) => offlineFallbackActive && Date.now() < offlineCircuitUntilMs && !isOnlineExamPath(p);

export function syncSilentModeInMemory(enabled) {
  const flag = Boolean(enabled);
  inMemorySilentMode = flag;
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
    window.dispatchEvent(new CustomEvent("brainspeak:silent-mode-changed", { detail: { enabled: flag } }));
  }
  return flag;
}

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
  if (inMemorySilentMode !== null) return inMemorySilentMode;
  if (typeof window === "undefined") return false;
  try {
    inMemorySilentMode = window.localStorage.getItem(SILENT_MODE_KEY) === "1";
    return inMemorySilentMode;
  } catch {
    return false;
  }
}

export function setSilentCommuteMode(enabled) {
  const flag = Boolean(enabled);
  inMemorySilentMode = flag;
  try {
    window.localStorage.setItem(SILENT_MODE_KEY, flag ? "1" : "0");
  } catch {
    // Authoritative inMemorySilentMode still holds the updated state
  }
  broadcastSyncEvent("SILENT_MODE_CHANGED", { enabled: flag });
  syncSilentModeInMemory(flag);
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
    if (!IS_CUSTOMER_EDITION && STUDIO_TAILSCALE_URL && isNativeAndroidShell() && window.localStorage.getItem("brainspeak_api_base_explicit_empty") !== "1") {
      return STUDIO_TAILSCALE_URL.replace(/\/+$/, "");
    }
  } catch { /* ignore */ }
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
  resetOfflineCircuit();
  try {
    if (!validated) {
      window.localStorage.removeItem(API_BASE_STORAGE_KEY); window.localStorage.removeItem(LEGACY_API_BASE_KEY);
      window.localStorage.setItem("brainspeak_api_base_explicit_empty", "1");
    } else {
      window.localStorage.setItem(API_BASE_STORAGE_KEY, validated); window.localStorage.removeItem(LEGACY_API_BASE_KEY);
      window.localStorage.removeItem("brainspeak_api_base_explicit_empty");
    }
  } catch { /* ignore */ }
  return getApiBaseUrl();
}

function isExplicitOfflineMode() {
  try { return typeof window !== "undefined" && window.localStorage.getItem("brainspeak_api_base_explicit_empty") === "1" && !getApiBaseUrl(); } catch { return false; }
}

function getScopedTokenKey(base = getApiBaseUrl()) {
  const origin = base || (typeof window !== "undefined" ? window.location?.origin || "default" : "default");
  return `${API_TOKEN_STORAGE_KEY}::${origin}`;
}

export function getApiToken(base = getApiBaseUrl()) {
  if (typeof window === "undefined") return "";
  try {
    const scoped = String(window.localStorage.getItem(getScopedTokenKey(base)) || "").trim();
    if (scoped) return scoped;
    return !base ? String(window.localStorage.getItem(API_TOKEN_STORAGE_KEY) || "").trim() : "";
  } catch { return ""; }
}

export function setApiToken(token) {
  const clean = String(token || "").trim();
  const key = getScopedTokenKey();
  try {
    if (!clean) { window.localStorage.removeItem(key); window.localStorage.removeItem(API_TOKEN_STORAGE_KEY); }
    else { window.localStorage.setItem(key, clean); }
  } catch { /* ignore */ }
  return getApiToken();
}

export function buildAuthHeaders(profileId = "owner_dogfooding", extraHeaders = {}, base = getApiBaseUrl()) {
  const tok = getApiToken(base);
  return { "X-BrainSpeak-Profile": profileId, ...(tok ? { Authorization: `Bearer ${tok}` } : {}), ...(extraHeaders || {}) };
}

export function buildApiUrl(path) {
  if (/^https?:\/\//i.test(path)) return path;
  return `${getApiBaseUrl()}${path}`;
}

export function buildWebSocketUrl(path, singleUseTicket = "") {
  const base = getApiBaseUrl() || (typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1:8765");
  const wsBase = base.replace(/^http:/i, "ws:").replace(/^https:/i, "wss:").replace(/\/+$/, "");
  const t = String(singleUseTicket || "").trim();
  const sep = path.includes("?") ? "&" : "?";
  return t ? `${wsBase}${path}${sep}ticket=${encodeURIComponent(t)}` : `${wsBase}${path}`;
}

function isNetworkError(err) {
  return err instanceof TypeError || err?.name === "AbortError" || /Failed to fetch|NetworkError|Load failed|timeout|aborted/i.test(String(err?.message || ""));
}

async function fetchWithTimeout(url, options, timeoutMs) {
  if (typeof AbortController === "undefined" || options?.signal) return fetch(url, options);
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(tid);
  }
}

async function dispatchOfflineJson(path, opts) {
  let body = null;
  if (opts?.body && typeof opts.body === "string") {
    try { body = JSON.parse(opts.body); } catch { body = null; }
  }
  const v4 = await tryHandleOfflineV4Route(path, opts?.method || "GET", body, opts?.headers || {});
  if (v4 !== null) return v4;
  if (path === "/api/v1/exams/start" || path.endsWith("/q7-gate") || isOfflineExamPath(path)) {
    await loadOfflineCorpusPack().catch(() => null);
  }
  return handleOfflineApiRequest(path, opts);
}

function mirrorOnlineReadThrough(path, method, data, capturedProfileGen) {
  const m = String(method || "GET").toUpperCase();
  if (!data) return;
  const isProfileGet = m === "GET" && /^\/api\/v1\/profile\/[^/]+$/.test(path);
  const isProfilePut = m === "PUT" && (path === "/api/v1/profile" || /^\/api\/v1\/profile\/[^/]+$/.test(path));
  if ((isProfileGet || isProfilePut) && data.profile_id) {
    if (capturedProfileGen === profileMirrorGen) mirrorProfileReadThrough(data, isProfilePut);
    return;
  }
  if (m !== "GET") return;
  if (/^\/api\/v1\/profile\/[^/]+\/scripts$/.test(path) && Array.isArray(data.scripts)) mirrorScriptsReadThrough(data.scripts);
  else if (/^\/api\/v1\/profile\/[^/]+\/personal-cards$/.test(path) && Array.isArray(data.cards)) mirrorPersonalCardsReadThrough(data.cards);
}

export async function apiJson(path, opts = {}, profileId = "owner_dogfooding") {
  const { headers: extraHeaders, ...restOpts } = opts;
  const isProfileReq = /^\/api\/v1\/profile\/[^/]+$/.test(path) || path === "/api/v1/profile";
  const reqProfileGen = isProfileReq ? ++profileMirrorGen : profileMirrorGen;
  if ((isStaticHostedOrigin() && !getApiBaseUrl()) || isExplicitOfflineMode() || isOfflineExamPath(path) || isCircuitOpenFor(path)) {
    offlineFallbackActive = true;
    return dispatchOfflineJson(path, opts);
  }
  try {
    const isForm = typeof FormData !== "undefined" && restOpts.body instanceof FormData;
    const timeoutMs = /preview|grade-variants|exams|instant-coach|prosody|stt/.test(path) || isForm ? 25000 : 8000;
    const res = await fetchWithTimeout(buildApiUrl(path), {
      ...restOpts,
      headers: { ...(isForm ? {} : { "Content-Type": "application/json" }), ...buildAuthHeaders(profileId, extraHeaders) },
    }, timeoutMs);
    let data;
    try { data = await res.json(); } catch { const err = new Error("INVALID_SERVER_JSON_RESPONSE"); err.status = res.status; throw err; }
    if (!res.ok) { const err = new Error(data?.detail || `HTTP ${res.status}`); err.status = res.status; throw err; }
    offlineFallbackActive = false; offlineCircuitUntilMs = 0;
    mirrorOnlineReadThrough(path, restOpts.method || "GET", data, reqProfileGen);
    return data;
  } catch (err) {
    if (isNetworkError(err)) {
      if (isOnlineExamPath(path)) throw new Error("서버 응답 시간 초과 또는 연결이 불안정합니다. 잠시 후 다시 시도해 주세요.");
      offlineFallbackActive = true; offlineCircuitUntilMs = Date.now() + OFFLINE_CIRCUIT_TTL_MS;
      if (isProfileReq && String(restOpts.method || "GET").toUpperCase() === "PUT") profileMirrorGen += 1;
      return dispatchOfflineJson(path, opts);
    }
    throw err;
  }
}

async function apiFormWithMeta(path, formData, profileId = "owner_dogfooding", pinnedBase = null) {
  const base = pinnedBase !== null ? pinnedBase : getApiBaseUrl();
  if ((isStaticHostedOrigin() && !base) || isExplicitOfflineMode() || isOfflineExamPath(path) || isCircuitOpenFor(path)) {
    offlineFallbackActive = true;
    return { data: handleOfflineApiRequest(path, { method: "POST", body: formData }), deliveredOnline: false };
  }
  const targetUrl = /^https?:\/\//i.test(path) ? path : `${base}${path}`;
  try {
    const res = await fetchWithTimeout(targetUrl, { method: "POST", headers: buildAuthHeaders(profileId, {}, base), body: formData }, 25000);
    let data;
    try { data = await res.json(); } catch { const err = new Error("INVALID_SERVER_JSON_RESPONSE"); err.status = res.status; throw err; }
    if (!res.ok) { const err = new Error(data?.detail || `HTTP ${res.status}`); err.status = res.status; throw err; }
    if (!data || typeof data !== "object" || Array.isArray(data) || Object.keys(data).length === 0) throw new Error("EMPTY_SERVER_ACK");
    offlineFallbackActive = false; offlineCircuitUntilMs = 0;
    return { data, deliveredOnline: true };
  } catch (err) {
    if (isNetworkError(err)) {
      if (isOnlineExamPath(path)) throw new Error("온라인 모의고사 채점 응답이 지연되었습니다. '녹음 완료 · 다음 문항'을 다시 눌러 동기화하세요.");
      offlineFallbackActive = true; offlineCircuitUntilMs = Date.now() + OFFLINE_CIRCUIT_TTL_MS;
      return { data: handleOfflineApiRequest(path, { method: "POST", body: formData }), deliveredOnline: false };
    }
    throw err;
  }
}

export async function apiForm(path, formData, profileId = "owner_dogfooding") {
  const { data } = await apiFormWithMeta(path, formData, profileId);
  return data;
}

const POSITIVE_ACK_STATUSES = new Set(["ok", "synced", "accepted", "saved", "completed"]);

function hasNegativeAckStatus(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return true;
  if (data.ok === false || data.saved === false) return true;
  if (data.status !== undefined) {
    if (typeof data.status !== "string" || !POSITIVE_ACK_STATUSES.has(data.status.trim().toLowerCase())) return true;
  }
  if (data.state !== undefined && (typeof data.state !== "object" || data.state === null || Array.isArray(data.state))) {
    return true;
  }
  return false;
}

function isVerifiedPositiveAck(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  if (data.error != null || data.detail != null || hasNegativeAckStatus(data)) return false;
  const hasValidStateObj = Boolean(data.state) && typeof data.state === "object" && !Array.isArray(data.state);
  const hasPositiveStatus =
    typeof data.status === "string" && POSITIVE_ACK_STATUSES.has(data.status.trim().toLowerCase());
  return (
    data.ok === true ||
    data.saved === true ||
    hasPositiveStatus ||
    hasValidStateObj ||
    Boolean(data.session_id) ||
    Boolean(data.practice_id) ||
    Boolean(data.script_id) ||
    Boolean(data.card_id)
  );
}

function getEffectiveApiOrigin(base = getApiBaseUrl()) {
  return base || (typeof window !== "undefined" && window.location?.origin ? window.location.origin : "same-origin");
}

function resolveUrlOrigin(url, fallbackOrigin) {
  const raw = String(url || "");
  if (/^\/\//.test(raw) && !/^https?:\/\//i.test(fallbackOrigin)) return "invalid-origin";
  try { return new URL(raw, /^https?:\/\//i.test(fallbackOrigin) ? fallbackOrigin : undefined).origin; } catch { return fallbackOrigin; }
}

export async function submitIdempotentFormWithOutbox({ path, attemptId, fields = {}, wavBlob = null, profileId = "owner_dogfooding" }) {
  const offlineOnly = isOfflineExamPath(path);
  const pinnedBase = getApiBaseUrl();
  const pinnedOrigin = getEffectiveApiOrigin(pinnedBase);
  const pinnedUrl = /^https?:\/\//i.test(path) ? path : `${pinnedBase}${path}`;
  if (!offlineOnly && resolveUrlOrigin(pinnedUrl, pinnedOrigin) !== pinnedOrigin) throw new Error("OUTBOX_ORIGIN_MISMATCH");
  if (!offlineOnly) await enqueueOutboxEntry({ attemptId, path, profileId, fields, wavBlob, targetOrigin: pinnedOrigin });
  const fd = new FormData();
  fd.append("attempt_id", attemptId);
  fd.append("request_id", attemptId);
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined && v !== null) fd.append(k, String(v));
  }
  if (wavBlob) fd.append("audio", wavBlob, `${attemptId}.wav`);
  const { data, deliveredOnline } = await apiFormWithMeta(path, fd, profileId, pinnedBase);
  if (!offlineOnly && deliveredOnline && isVerifiedPositiveAck(data)) {
    await markOutboxSynced(attemptId);
    broadcastSyncEvent("OUTBOX_FLUSHED", { attemptId });
  }
  return data;
}

export async function flushPendingOutbox(profileId = "owner_dogfooding") {
  if ((isStaticHostedOrigin() && !getApiBaseUrl()) || isExplicitOfflineMode()) return 0;
  return runWithOutboxWebLock(async () => {
    const pending = await listPendingOutboxEntries();
    let synced = 0;
    for (const item of pending) {
      if (isOfflineExamPath(item.path)) { await markOutboxSynced(item.attempt_id).catch(() => {}); continue; }
      const activeBase = getApiBaseUrl();
      const activeOrigin = getEffectiveApiOrigin(activeBase);
      if (item.target_origin !== activeOrigin && !(!item.target_origin && !activeBase)) continue;
      const targetUrl = /^https?:\/\//i.test(item.path) ? item.path : `${activeBase}${item.path}`;
      if (resolveUrlOrigin(targetUrl, activeOrigin) !== activeOrigin) continue;
      try {
        const fd = new FormData();
        fd.append("attempt_id", item.attempt_id);
        fd.append("request_id", item.attempt_id);
        for (const [k, v] of Object.entries(item.fields || {})) fd.append(k, String(v));
        if (item.wav_blob) fd.append("audio", item.wav_blob, `${item.attempt_id}.wav`);
        const res = await fetchWithTimeout(targetUrl, {
          method: "POST",
          headers: buildAuthHeaders(item.profile_id || profileId, {}, activeBase),
          body: fd,
        }, 15000);
        if (res.ok) {
          const ack = await res.json().catch(() => null);
          if (isVerifiedPositiveAck(ack)) {
            await markOutboxSynced(item.attempt_id);
            synced += 1;
          }
        } else if (res.status === 409) {
          const body = await res.json().catch(() => null);
          if (
            body &&
            typeof body === "object" &&
            !Array.isArray(body) &&
            !hasNegativeAckStatus(body) &&
            (body.idempotent_replay === true || body.duplicate_attempt === true)
          ) {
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

export function showToast(message, tone = "info", durationMs = 4000, opts = {}) {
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
  el.dataset.otaReady = opts?.otaReady === true ? "1" : "0";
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
