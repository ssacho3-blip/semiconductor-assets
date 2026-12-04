/* BrainDeck V2 — Single Native/Web Platform Bridge Facade (<= 450 LOC).
 * Routes TTS, Clipboard, and SAF JSON Backup Export/Import through AndroidNativeBridge
 * when running inside the native Android WebView shell, with clean Web PWA fallbacks.
 */
(function () {
  "use strict";

  const pending = Object.create(null);

  function _bridge() {
    return window.BrainDeckAndroidBridge || null;
  }

  function isAndroidNative() {
    const b = _bridge();
    return Boolean(b && typeof b.isNativePlatform === "function" && b.isNativePlatform());
  }

  function _settle(kind, payload) {
    const resolver = pending[kind];
    if (!resolver) return;
    delete pending[kind];
    resolver(payload && typeof payload === "object" ? payload : { ok: false, error: "E_INVALID_PAYLOAD" });
  }

  window.__braindeckNativeCb = function (kind, payload) {
    _settle(String(kind || ""), payload);
  };

  function speak(text, lang, rate) {
    const clean = String(text || "").trim();
    if (!clean) return false;
    const b = _bridge();
    if (b && typeof b.speakText === "function") {
      try {
        return Boolean(b.speakText(clean, String(lang || "ko-KR"), Number(rate || 1.0)));
      } catch (_e) {
        return false;
      }
    }
    if (typeof window.speechSynthesis === "undefined" || typeof window.SpeechSynthesisUtterance === "undefined") {
      return false;
    }
    const utt = new window.SpeechSynthesisUtterance(clean);
    utt.lang = String(lang || "ko-KR");
    utt.rate = Number(rate || 1.0);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utt);
    return true;
  }

  function stopSpeaking() {
    const b = _bridge();
    if (b && typeof b.stopSpeaking === "function") {
      try { b.stopSpeaking(); return true; } catch (_e) { return false; }
    }
    if (typeof window.speechSynthesis !== "undefined") {
      window.speechSynthesis.cancel();
      return true;
    }
    return false;
  }

  function copyText(text) {
    const val = String(text || "");
    if (!val) return Promise.resolve(false);
    const b = _bridge();
    if (b && typeof b.copyToClipboard === "function") {
      try {
        return Promise.resolve(Boolean(b.copyToClipboard(val)));
      } catch (_e) {
        return Promise.resolve(false);
      }
    }
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      return navigator.clipboard.writeText(val).then(() => true).catch(() => false);
    }
    return Promise.resolve(false);
  }

  function exportJsonBackup(jsonStr, filename) {
    const payload = String(jsonStr || "");
    const safeName = String(filename || "braindeck-v2-backup.json");
    if (!payload) return Promise.resolve({ ok: false, error: "E_EMPTY_PAYLOAD" });
    const b = _bridge();
    if (b && typeof b.exportBackupJson === "function") {
      return new Promise((resolve) => {
        if (pending.exportBackup) _settle("exportBackup", { ok: false, canceled: true });
        pending.exportBackup = resolve;
        try {
          const launched = b.exportBackupJson(payload, safeName);
          if (!launched) _settle("exportBackup", { ok: false, error: "E_BRIDGE_REJECTED" });
        } catch (_e) {
          _settle("exportBackup", { ok: false, error: "E_BRIDGE_EXCEPTION" });
        }
      });
    }
    try {
      const blob = new Blob([payload], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      try {
        a.href = url;
        a.download = safeName;
        document.body.appendChild(a);
        a.click();
      } finally {
        if (a.parentNode) a.parentNode.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      return Promise.resolve({ ok: true });
    } catch (_e) {
      return Promise.resolve({ ok: false, error: "E_WEB_EXPORT_FAILED" });
    }
  }

  function importJsonBackup() {
    const b = _bridge();
    if (b && typeof b.importBackupJson === "function") {
      return new Promise((resolve) => {
        if (pending.importBackup) _settle("importBackup", { ok: false, canceled: true });
        pending.importBackup = resolve;
        try {
          const launched = b.importBackupJson();
          if (!launched) _settle("importBackup", { ok: false, error: "E_BRIDGE_REJECTED" });
        } catch (_e) {
          _settle("importBackup", { ok: false, error: "E_BRIDGE_EXCEPTION" });
        }
      });
    }
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "application/json,.json";
      let settled = false;
      const done = (res) => {
        if (settled) return;
        settled = true;
        resolve(res);
      };
      input.addEventListener("cancel", () => done({ ok: false, canceled: true }));
      input.addEventListener("change", () => {
        const file = input.files && input.files[0];
        if (!file) { done({ ok: false, canceled: true }); return; }
        if (file.size > 8 * 1024 * 1024) { done({ ok: false, error: "E_BACKUP_TOO_LARGE" }); return; }
        const reader = new FileReader();
        reader.onload = () => done({ ok: true, data: String(reader.result || "") });
        reader.onerror = () => done({ ok: false, error: "E_FILE_READ_FAILED" });
        reader.readAsText(file, "utf-8");
      });
      input.click();
    });
  }

  function hasNativeOcr() {
    const b = _bridge();
    return Boolean(b && typeof b.scanImageOcr === "function");
  }

  function scanImageOcr() {
    const b = _bridge();
    if (!b || typeof b.scanImageOcr !== "function") {
      return Promise.resolve({ ok: false, error: "E_NATIVE_OCR_UNAVAILABLE" });
    }
    return new Promise((resolve) => {
      if (pending.scanOcr) _settle("scanOcr", { ok: false, canceled: true });
      pending.scanOcr = resolve;
      try {
        const launched = b.scanImageOcr();
        if (!launched) _settle("scanOcr", { ok: false, error: "E_BRIDGE_REJECTED" });
      } catch (_e) {
        _settle("scanOcr", { ok: false, error: "E_BRIDGE_EXCEPTION" });
      }
    });
  }

  window.BrainDeckV2NativeBridge = {
    isAndroidNative,
    hasNativeOcr,
    speak,
    stopSpeaking,
    copyText,
    exportJsonBackup,
    importJsonBackup,
    scanImageOcr,
  };
})();
