// AUTO-GENERATED FROM TypeScript SSOT via scripts/compile_ts_ssot.mjs — DO NOT EDIT MANUALLY.
/**
 * Pure-Domain V4 4-Step Navigation, Samsung Grade Presets, Survey 3-Principles Advisor & Offline Guards.
 * ZERO DOM, ZERO I/O, ZERO Timers — compiled to .js via scripts/compile_ts_ssot.mjs.
 */

export const V4_ROUTES                     = ["step1", "step2", "step3", "step4"];

export const SAMSUNG_PRESETS

  = {
  SAMSUNG_3: {
    id: "SAMSUNG_3",
    labelKo: "삼성 3등급 (IM1~IM2)",
    targetGrade: "IM2",
    difficulty: 4,
    goalKo: "취업 · 기본 어학 자격 요건",
  },
  SAMSUNG_2: {
    id: "SAMSUNG_2",
    labelKo: "삼성 2등급 (IM3~IH)",
    targetGrade: "IH",
    difficulty: 5,
    goalKo: "진급 · eMBA 핵심 타깃",
  },
  SAMSUNG_1: {
    id: "SAMSUNG_1",
    labelKo: "삼성 1등급 (AL)",
    targetGrade: "AL",
    difficulty: 6,
    goalKo: "반영구 어학 졸업 · 주재원",
  },
  CUSTOM: {
    id: "CUSTOM",
    labelKo: "직접 설정 (IL~AL)",
    targetGrade: "IH",
    difficulty: 5,
    goalKo: "개인 목표 등급 직접 선택",
  },
};

export const SURVEY_SAFETY_RULES_KO                    = [
  "① 최소의 법칙: 실제 시험 서베이는 최소 12항목 요건만 채워 시험 범위를 압축하세요.",
  "② 묶음의 법칙: 공원·조깅·카페·국내여행·집처럼 내 스토리 1개로 3~5주제를 방어할 유사 항목을 묶으세요.",
  "③ 독점의 원칙: 같은 설문 번호에서는 1개 주제만 출제됩니다. 직장인 '관리자(Manager)=예'는 고난도 질문이 집중되므로 주의하세요.",
];

export const Q1_SELF_INTRO_TEMPLATE = {
  title: "Q1 45초 담백한 자기소개 (실전 채점 반영)",
  topicId: "home",
  questionRole: "description",
  personalAnchorCue: "내 현재 직장·거주지·주말 취미를 45초로 담백하게 소개",
  keywords: ["work at a tech company", "live in an apartment", "coffee shops", "weekend walks"],
  naturalScriptEn:
    "Hi there, I'm happy to start the interview today. I work at a tech company and live in a cozy apartment near a subway station. On weekdays my schedule gets pretty busy, so on weekends I love grabbing iced coffee and taking walks by the park. That's a quick introduction about me.",
};

export function normalizeV4Route(raw                           )          {
  const s = String(raw || "").trim().toLowerCase().replace(/^#\/?/, "");
  if (s === "step1" || s === "setup" || s === "onboarding" || s === "wizard") return "step1";
  if (s === "step2" || s === "scripts" || s === "script" || s === "home" || s === "shadow" || s === "story") {
    return "step2";
  }
  if (s === "step3" || s === "drills" || s === "practice" || s === "roleplay") return "step3";
  if (s === "step4" || s === "exam" || s === "cbt" || s === "report") return "step4";
  return "step2";
}

export function isPhoneRoleplayQuestion(comboType        , comboRole        )          {
  // Q11 (rp_ask) & Q12 (rp_problem) use phone-call UI; Q13 (rp_past) is standard narrative UI.
  return comboType === "roleplay" && (comboRole === "rp_ask" || comboRole === "rp_problem");
}

export function evaluateSurveySelectionCount(selectedIds                   )

  {
  const count = Array.from(new Set(selectedIds || [])).length;
  if (count === 0) {
    return {
      canStartApp: false,
      meetsRealExamMin12: false,
      messageKo: "관심 주제를 1개 이상 선택하면 바로 Step 2 학습을 시작할 수 있습니다.",
    };
  }
  if (count < 12) {
    return {
      canStartApp: true,
      meetsRealExamMin12: false,
      messageKo: `${count}개 선택됨 (앱 학습 즉시 가능 · 실제 OPIc 시험장에서는 최소 12항목 체크 필요)`,
    };
  }
  return {
    canStartApp: true,
    meetsRealExamMin12: true,
    messageKo: `${count}개 선택됨 — 실전 OPIc 12항목 서베이 조건 충족 (최소·묶음·독점 원칙 적용 완료)`,
  };
}

export function hasUntranslatedKorean(text        )          {
  return /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/.test(String(text || ""));
}

export function suggestEnglishChipsForTopic(
  topicId        ,
  koChipsDict
)                                        {
  const key = String(topicId || "").trim().toLowerCase();
  return koChipsDict[key] || koChipsDict.default || [];
}

//# sourceURL=web/src/v4-app-viewmodel.ts
