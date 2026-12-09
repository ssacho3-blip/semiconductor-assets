/* BrainDeck V2.3 — Pure Auto-Update Decision & Formatting ViewModel (<= 450 LOC).
 * Strictly pure JS (ZERO DOM / storage / network I/O) for MVVM + DDT verification.
 */
(function (root) {
  "use strict";

  const DEFAULT_CHECK_INTERVAL_MS = 60 * 1000;
  const DEFAULT_RELOAD_WINDOW_MS = 60 * 1000;
  const SEMVER_RE = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

  function parseSemVer(raw) {
    if (typeof raw !== "string") return null;
    const m = SEMVER_RE.exec(raw.trim());
    if (!m) return null;
    return [Number(m[1]), Number(m[2]), Number(m[3])];
  }

  function compareVersionTuple(remote, current) {
    const rCode = Number(remote && remote.versionCode);
    const cCode = Number(current && current.versionCode);
    if (Number.isInteger(rCode) && rCode > 0 && Number.isInteger(cCode) && cCode > 0) {
      if (rCode !== cCode) return rCode > cCode ? 1 : -1;
    }
    const rSem = parseSemVer(remote && remote.versionName);
    const cSem = parseSemVer(current && current.versionName);
    if (rSem && cSem) {
      for (let i = 0; i < 3; i += 1) {
        if (rSem[i] !== cSem[i]) return rSem[i] > cSem[i] ? 1 : -1;
      }
      return 0;
    }
    return 0;
  }

  function shouldThrottleCheck(lastCheckedMs, nowMs, minIntervalMs) {
    const interval = typeof minIntervalMs === "number" && minIntervalMs > 0
      ? minIntervalMs
      : DEFAULT_CHECK_INTERVAL_MS;
    const last = Number(lastCheckedMs);
    const now = Number(nowMs);
    if (!Number.isFinite(now) || now <= 0) return false;
    if (!Number.isFinite(last) || last <= 0) return false;
    if (now < last) return false;
    return (now - last) < interval;
  }

  function isReloadLoopGuarded(lastReloadMs, nowMs, windowMs) {
    const win = typeof windowMs === "number" && windowMs > 0
      ? windowMs
      : DEFAULT_RELOAD_WINDOW_MS;
    const last = Number(lastReloadMs);
    const now = Number(nowMs);
    if (!Number.isFinite(last) || last <= 0 || !Number.isFinite(now) || now < last) {
      return false;
    }
    return (now - last) < win;
  }

  function decideReloadPolicy(input) {
    const state = input && typeof input === "object" ? input : {};
    if (!state.updateReady) {
      return { action: "noop", reason: "no_update_ready" };
    }
    if (state.isFirstInstall) {
      return { action: "noop", reason: "first_install_no_reload" };
    }
    if (isReloadLoopGuarded(state.lastReloadMs, state.nowMs, state.reloadWindowMs)) {
      return { action: "banner", reason: "reload_loop_guarded" };
    }
    if (state.isTyping || state.modalOpen || state.hasUnsavedDraft) {
      return { action: "banner", reason: "defer_active_user_input" };
    }
    return { action: "auto_reload", reason: "safe_immediate_apply" };
  }

  function formatVersionBadge(baseVersionName, baseVersionCode, otaStatus) {
    const cleanName = typeof baseVersionName === "string" && baseVersionName.trim()
      ? baseVersionName.trim()
      : "2.3.0";
    const cleanCode = Number.isInteger(baseVersionCode) && baseVersionCode > 0
      ? baseVersionCode
      : 212;
    if (
      otaStatus
      && typeof otaStatus === "object"
      && otaStatus.source === "ota"
      && Number.isInteger(otaStatus.activeVersionCode)
      && otaStatus.activeVersionCode > 0
      && typeof otaStatus.activeVersionName === "string"
      && otaStatus.activeVersionName.trim()
    ) {
      return "v" + otaStatus.activeVersionName.trim() + " · b" + otaStatus.activeVersionCode + " (OTA)";
    }
    return "v" + cleanName + " · b" + cleanCode;
  }

  function formatUpdateBanner(payload) {
    const p = payload && typeof payload === "object" ? payload : {};
    const vName = typeof p.versionName === "string" ? p.versionName.trim() : "";
    const vCode = Number.isInteger(p.versionCode) && p.versionCode > 0 ? p.versionCode : 0;
    const tag = vName && vCode ? ("v" + vName + " · b" + vCode) : (vName ? ("v" + vName) : "최신 버전");
    if (p.applied) {
      return {
        visible: true,
        text: "새 버전(" + tag + ")이 자동 적용되었습니다.",
        buttonLabel: "",
        showApplyButton: false,
      };
    }
    return {
      visible: true,
      text: "새 버전(" + tag + ")이 준비되었습니다. 지금 바로 적용할 수 있어요.",
      buttonLabel: "지금 적용",
      showApplyButton: true,
    };
  }

  function formatUpdateCheckStatus(state, meta) {
    const s = typeof state === "string" ? state.trim() : "";
    const m = meta && typeof meta === "object" ? meta : {};
    const vName = typeof m.versionName === "string" ? m.versionName.trim() : "";
    const vCode = Number.isInteger(m.versionCode) && m.versionCode > 0 ? m.versionCode : 0;
    const tag = vName && vCode ? ("v" + vName + " · b" + vCode) : (vName ? ("v" + vName) : "");
    if (s === "checking") return "업데이트 확인 중…";
    if (s === "up_to_date") return tag ? ("이미 최신 버전입니다 (" + tag + ").") : "이미 최신 버전입니다.";
    if (s === "ready") return tag ? ("새 버전(" + tag + ") 준비 완료") : "새 버전이 준비되었습니다.";
    if (s === "throttled") return "잠시 후 다시 확인할 수 있습니다.";
    if (s === "in_flight") return "이미 업데이트를 확인 중입니다.";
    if (s === "offline_or_fetch_failed") return "오프라인 상태이거나 서버에 연결할 수 없습니다.";
    if (s === "staging_verify_failed") return "업데이트 파일 검증에 실패했습니다. 네트워크 확인 후 다시 시도해 주세요.";
    if (s === "slot_swap_failed") return "업데이트 슬롯 전환에 실패했습니다. 앱을 다시 실행해 주세요.";
    if (s === "malformed_manifest") return "업데이트 매니페스트 형식이 올바르지 않습니다.";
    if (s === "invalid_url") return "업데이트 서버 주소 검증에 실패했습니다.";
    if (s === "exception") return "업데이트 확인 중 오류가 발생했습니다. 다시 시도해 주세요.";
    if (s === "apply_failed") return "업데이트 적용에 실패했습니다. 다시 시도해 주세요.";
    if (s === "rejected:E_OTA_REQUIRES_NEWER_NATIVE_SHELL") return "새 앱(APK) 설치가 필요합니다";
    if (s.startsWith("rejected:")) return "보안·호환성 검증으로 보류됨 (" + s.slice(9) + ")";
    return "자동 업데이트 대기";
  }

  const api = {
    DEFAULT_CHECK_INTERVAL_MS,
    DEFAULT_RELOAD_WINDOW_MS,
    parseSemVer,
    compareVersionTuple,
    shouldThrottleCheck,
    isReloadLoopGuarded,
    decideReloadPolicy,
    formatVersionBadge,
    formatUpdateBanner,
    formatUpdateCheckStatus,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === "object") {
    root.BrainDeckV2AutoUpdateVM = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
