/**
 * BrainSpeak Dual-Edition Runtime Configuration (SSOT).
 *
 * - Default in `web/` is `personal` (Mac Studio Tailscale + personal signed OTA + owner profile).
 * - `scripts/build_customer_release.py` overwrites ONLY this single file in the staged customer bundle
 *   with `EDITION = "customer"` and empty personal URLs so zero personal endpoints/identifiers ship to customers.
 */

export const EDITION = "personal";
export const IS_CUSTOMER_EDITION = EDITION === "customer";

// Personal-edition endpoints (strictly empty "" in customer builds)
export const STUDIO_TAILSCALE_URL = "https://ssacho3-mac-macstudio.tail8b8fc5.ts.net";
export const OTA_MANIFEST_URL = "https://ssacho3-blip.github.io/semiconductor-assets/brainspeak/ota_manifest.json";

const DEVICE_PROFILE_STORAGE_KEY = "brainspeak_device_profile_id_v1";

export const CUSTOMER_GOAL_PRESETS = Object.freeze({
  SAMSUNG_3: {
    id: "SAMSUNG_3",
    labelKo: "중급 목표 (IM1~IM2)",
    targetGrade: "IM2",
    difficulty: 4,
    goalKo: "취업 · 기본 어학 자격 요건",
  },
  SAMSUNG_2: {
    id: "SAMSUNG_2",
    labelKo: "고급 목표 (IM3~IH)",
    targetGrade: "IH",
    difficulty: 5,
    goalKo: "실무 · 승진 핵심 타깃",
  },
  SAMSUNG_1: {
    id: "SAMSUNG_1",
    labelKo: "최고급 목표 (AL)",
    targetGrade: "AL",
    difficulty: 6,
    goalKo: "네이티브 수준 자유 발화",
  },
  CUSTOM: {
    id: "CUSTOM",
    labelKo: "직접 설정 (IL~AL)",
    targetGrade: "IH",
    difficulty: 5,
    goalKo: "개인 목표 등급 직접 선택",
  },
});

export function getGoalPresets(personalPresets) {
  return IS_CUSTOMER_EDITION ? CUSTOMER_GOAL_PRESETS : personalPresets;
}

export function getOrCreateProfileId() {
  if (!IS_CUSTOMER_EDITION) return "owner_dogfooding";
  if (typeof window === "undefined") return "bs_learner_local";
  try {
    const existing = String(window.localStorage.getItem(DEVICE_PROFILE_STORAGE_KEY) || "").trim();
    if (/^bs_learner_[a-z0-9]{6,20}$/.test(existing)) return existing;
    const rand =
      typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function"
        ? Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("")
        : Math.random().toString(36).slice(2, 12);
    const created = `bs_learner_${rand.slice(0, 10)}`;
    window.localStorage.setItem(DEVICE_PROFILE_STORAGE_KEY, created);
    return created;
  } catch {
    return "bs_learner_local";
  }
}
