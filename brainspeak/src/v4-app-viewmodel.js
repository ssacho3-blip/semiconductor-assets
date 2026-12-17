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
  "① 최소의 법칙: 실제 시험은 Part 1~3(직업·거주)과 별도로 Q4 여가(2+)·Q5 취미(1+)·Q6 운동(1+)·Q7 휴가/출장(1+) 합계 12개만 채워 범위를 압축하세요.",
  "② 묶음의 법칙: 공원·조깅·카페·국내여행·집처럼 내 스토리 1개로 3~5주제를 방어할 유사 항목을 묶으세요.",
  "③ 과다 선택 주의: 12개를 크게 초과하면 출제 범위가 넓어져 준비 부담이 커집니다. 직장인 '관리자(Manager)=예'는 고난도 업무 질문이 집중되므로 주의하세요.",
];

export const Q1_SELF_INTRO_TEMPLATE = {
  title: "Q1 45초 자기소개",
  topicId: "home",
  questionRole: "description",
  personalAnchorCue: "채점 미반영 워밍업 · 내 직장·거주지·주말 취미를 45초로 담백하게 소개",
  keywords: ["work at a tech company", "live in an apartment", "coffee shops", "weekend walks"],
  naturalScriptEn:
    "Hi there, I'm happy to start the interview today. I work at a tech company and live in a cozy apartment near a subway station. On weekdays my schedule gets pretty busy, so on weekends I love grabbing iced coffee and taking walks by the park. That's a quick introduction about me.",
};

export const TOPIC_LABELS_KO                                   = {
  intro: "자기소개 (워밍업)",
  home: "집 · 거주지", cafe: "카페 · 커피숍", work_office: "직장 · 사무실", business_trip: "출장 · 외근",
  commute_daily: "출퇴근 일상", work_training: "사내 교육 · 세미나", parks: "공원 산책", beach: "해변 · 바다",
  camping_hiking: "캠핑 · 하이킹", staycation: "집에서 휴가", travel_domestic: "국내 여행", travel_overseas: "해외 여행",
  travel: "여행", movies: "영화 감상", concerts: "콘서트 · 공연", music: "음악 감상",
  jogging: "조깅 · 걷기", gym_fitness: "헬스 · 피트니스", racket_golf_swim: "골프 · 테니스 · 수영", no_sports: "운동을 전혀 하지 않음",
  shopping: "쇼핑", bars_pubs: "술집 · 동네 펍", driving: "자동차 · 운전", cooking: "요리",
  reading_study: "독서 · 자기계발", personal_finance: "재테크 · 소비 관리", family: "가족 · 친구",
  parenting_family_outing: "가족 나들이", pets: "반려동물",
  bank: "돌발 · 은행", fashion: "돌발 · 패션", furniture_appliances: "돌발 · 가구/가전",
  gatherings_celebrations: "돌발 · 모임/파티", geography: "돌발 · 지형", health_hospital: "돌발 · 건강/병원",
  health: "돌발 · 건강", holidays: "돌발 · 명절/축제", hotel: "돌발 · 호텔/숙소",
  housework_chores: "돌발 · 집안일", korea_industry: "돌발 · 한국 산업", library: "돌발 · 도서관",
  neighbors_appointments: "돌발 · 이웃/약속", public_transport: "돌발 · 대중교통", transportation: "돌발 · 교통",
  recycling: "돌발 · 재활용", restaurants_food: "돌발 · 식당/외식", restaurant: "롤플레이 · 식당",
  technology: "돌발 · 기술/스마트폰", tech: "기술 · 기기", tv_news_media: "돌발 · TV/뉴스", weather: "돌발 · 날씨",
  issue_ai_work: "이슈 · AI와 일자리", issue_climate_env: "이슈 · 기후변화", issue_delivery_waste: "이슈 · 배달/포장재",
  issue_digital_privacy: "이슈 · 디지털 프라이버시", issue_housing_single: "이슈 · 1인가구/주거비",
  issue_mobility: "이슈 · 친환경 모빌리티", issue_ott_media: "이슈 · OTT/숏폼", issue_remote_work: "이슈 · 재택/하이브리드",
  roleplay: "롤플레이", advanced: "비교 · 이슈",
};

export function interleaveDrillsBySurveyAndTopic                                               (
  drills                                 ,
  selectedSurveys                                      ,
  limit = 40,
  chunkPerTopic = 1
)      {
  const list = Array.isArray(drills) ? drills : [];
  if (list.length === 0) return [];
  const cap = Number.isFinite(Number(limit)) ? Math.max(1, Number(limit)) : 40;
  const step = Math.max(1, Number(chunkPerTopic || 1));
  const buckets = new Map             ();
  for (const item of list) {
    const tid = normalizeSurveyTopicId(item?.topic_id || item?.tid || "");
    if (!buckets.has(tid)) buckets.set(tid, []);
    buckets.get(tid) .push(item);
  }
  const orderedKeys           = [];
  const seen = new Set        ();
  for (const raw of selectedSurveys || []) {
    const tid = normalizeSurveyTopicId(raw);
    if (tid && buckets.has(tid) && !seen.has(tid)) {
      seen.add(tid);
      orderedKeys.push(tid);
    }
  }
  for (const tid of buckets.keys()) {
    if (!seen.has(tid)) {
      seen.add(tid);
      orderedKeys.push(tid);
    }
  }
  const out      = [];
  let offset = 0;
  while (out.length < cap) {
    let progressed = false;
    for (const tid of orderedKeys) {
      const q = buckets.get(tid);
      if (q && offset < q.length) {
        const slice = q.slice(offset, offset + step);
        for (const item of slice) {
          out.push(item);
          if (out.length >= cap) break;
        }
        progressed = true;
        if (out.length >= cap) break;
      }
    }
    if (!progressed) break;
    offset += step;
  }
  return out;
}

export function formatTopicLabelKo(topicId                           )         {
  const key = normalizeSurveyTopicId(topicId);
  if (!key) return "일반 주제";
  return TOPIC_LABELS_KO[key] || key.replace(/_/g, " ");
}

export function normalizeSurveyTopicId(topicId                           )         {
  const key = String(topicId || "").trim().toLowerCase();
  if (key === "travel") return "travel_domestic";
  return key;
}

export function mapDrillRoleToStudioRole(comboRole                           )         {
  const r = String(comboRole || "").trim().toLowerCase();
  if (r === "rp_ask" || r === "rp_problem" || r === "ask_eva" || r === "roleplay") return "roleplay";
  if (r === "rp_past" || r === "past") return "past";
  if (r === "compare") return "compare";
  if (r === "issue") return "issue";
  if (r === "routine") return "routine";
  return "description";
}

const FALLBACK_SURVEY_IDS                    = ["home", "cafe", "parks", "travel_domestic"];
const KNOWN_NON_SURVEY_IDS                      = new Set([
  "korea_industry", "recycling", "weather", "health", "transportation",
  "bank", "hotel", "restaurant", "issue_ai_work",
]);

/**
 * Step 2 topic dropdown MUST reflect ONLY the user's Step 1 selected survey topics.
 * Unexpected / roleplay / issue topics appear ONLY when arriving from a concrete Step 3/4 question context.
 */
export function buildStep2TopicOptions(
  selectedSurveyIds                                      ,
  corpusTopics                                                                                          ,
  prefillTopicId
)                     {
  const byId = new Map                                               ();
  for (const t of corpusTopics || []) {
    const id = String(t?.topic_id || "").trim().toLowerCase();
    if (!id) continue;
    byId.set(id, { name_ko: String(t?.name_ko || "").trim(), category: String(t?.category || "").trim() });
  }
  const cleanLabel = (id        , fallbackPrefix = "")         => {
    const meta = byId.get(id);
    if (meta?.name_ko) {
      const stripped = meta.name_ko.replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
      return fallbackPrefix ? `${stripped} (${fallbackPrefix})` : stripped;
    }
    const base = formatTopicLabelKo(id);
    return fallbackPrefix ? `${base} (${fallbackPrefix})` : base;
  };

  const normalizedSurveys           = [];
  const seen = new Set        ();
  const rawList = Array.isArray(selectedSurveyIds) && selectedSurveyIds.length > 0 ? selectedSurveyIds : FALLBACK_SURVEY_IDS;
  for (const raw of rawList) {
    const id = normalizeSurveyTopicId(raw);
    if (!id || id === "no_sports" || seen.has(id)) continue;
    const meta = byId.get(id);
    if ((meta && meta.category && meta.category !== "survey") || (!meta && KNOWN_NON_SURVEY_IDS.has(id))) continue;
    seen.add(id);
    normalizedSurveys.push(id);
  }
  const effectiveSurveys = normalizedSurveys.length > 0 ? normalizedSurveys : [...FALLBACK_SURVEY_IDS];
  const out                     = effectiveSurveys.map((id) => ({
    id,
    labelKo: cleanLabel(id),
    fromDrill: false,
  }));

  const preId = normalizeSurveyTopicId(prefillTopicId);
  if (preId && !out.some((item) => item.id === preId)) {
    const meta = byId.get(preId);
    const isNonSurvey = (meta?.category && meta.category !== "survey") || (!meta && KNOWN_NON_SURVEY_IDS.has(preId));
    out.unshift({ id: preId, labelKo: cleanLabel(preId, isNonSurvey ? "연습문제" : ""), fromDrill: true });
  }
  return out;
}

export function buildStep2RoleOptions(isDrillPrefill         , activeRole                )                     {
  const base                     = [
    ["description", "묘사"],
    ["routine", "루틴"],
    ["past", "기억 경험"],
    ["compare", "비교"],
  ];
  const role = String(activeRole || "").trim().toLowerCase();
  if (isDrillPrefill || role === "roleplay") base.push(["roleplay", "롤플레이"]);
  if (isDrillPrefill || role === "issue") base.push(["issue", "사회 이슈"]);
  return base;
}

/**
 * Select role-matching questions for Step 2 Q&A drafting (default 2 shown, expandable via "질문 더 보기").
 * If a role has fewer items than requested, appends other questions from the same topic so "더 보기" always helps.
 */
export function selectStep2QuestionsForRole(
  topicDrills                                                          ,
  role                           ,
  visibleCount = 2,
  prefillPrompt
)                                                                         {
  const targetRole = String(role || "description").trim().toLowerCase();
  const norm = (d                            , idx        , isOtherRole = false)                    => ({
    question_id: String(d.question_id || `q_${idx}`),
    topic_id: String(d.topic_id || ""),
    combo_role: String(d.combo_role || targetRole),
    prompt_en: String(d.prompt_en || "").trim(),
    prompt_hint_ko: String(d.prompt_hint_ko || "").trim(),
    keywords: Array.isArray(d.keywords) ? d.keywords.map((k) => String(k).trim()).filter(Boolean) : [],
    isOtherRole,
  });

  const ordered                      = [];
  const seenEn = new Set        ();
  const pushUnique = (item                   ) => {
    const key = item.prompt_en.toLowerCase();
    if (!key || seenEn.has(key)) return;
    seenEn.add(key);
    ordered.push(item);
  };

  if (prefillPrompt?.promptEn && mapDrillRoleToStudioRole(prefillPrompt.role) === targetRole) {
    pushUnique({
      question_id: "prefill_active",
      topic_id: String(prefillPrompt.topicId || ""),
      combo_role: String(prefillPrompt.role || targetRole),
      prompt_en: String(prefillPrompt.promptEn).trim(),
      prompt_hint_ko: String(prefillPrompt.promptHintKo || "").trim(),
      keywords: Array.isArray(prefillPrompt.keywords) ? [...prefillPrompt.keywords] : [],
      isOtherRole: false,
    });
  }

  const all = Array.isArray(topicDrills) ? topicDrills : [];
  all.forEach((d, i) => {
    if (mapDrillRoleToStudioRole(d.combo_role) === targetRole) pushUnique(norm(d, i, false));
  });
  if (prefillPrompt?.promptEn && mapDrillRoleToStudioRole(prefillPrompt.role) !== targetRole) {
    pushUnique({
      question_id: "prefill_active",
      topic_id: String(prefillPrompt.topicId || ""),
      combo_role: String(prefillPrompt.role || targetRole),
      prompt_en: String(prefillPrompt.promptEn).trim(),
      prompt_hint_ko: String(prefillPrompt.promptHintKo || "").trim(),
      keywords: Array.isArray(prefillPrompt.keywords) ? [...prefillPrompt.keywords] : [],
      isOtherRole: true,
    });
  }
  all.forEach((d, i) => {
    if (mapDrillRoleToStudioRole(d.combo_role) !== targetRole) pushUnique(norm(d, i, true));
  });

  const cap = Number.isFinite(Number(visibleCount)) ? Math.max(2, Number(visibleCount)) : 2;
  const visible = ordered.slice(0, cap);
  return { visible, totalCount: ordered.length, hasMore: ordered.length > visible.length };
}

export function mergeRecommendedKeywords(
  questionKeywords                                      ,
  topicKeywords                                      ,
  limit = 6
)           {
  const out           = [];
  const seen = new Set        ();
  for (const raw of [...(questionKeywords || []), ...(topicKeywords || [])]) {
    const k = String(raw || "").trim();
    if (!k || hasUntranslatedKorean(k)) continue;
    const low = k.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    out.push(k);
    if (out.length >= limit) break;
  }
  return out;
}

export function toggleKeywordInList(currentKeywords                   , keyword        , maxCount = 5)           {
  const clean = String(keyword || "").trim();
  if (!clean) return [...currentKeywords];
  const low = clean.toLowerCase();
  const exists = currentKeywords.some((k) => String(k).trim().toLowerCase() === low);
  if (exists) return currentKeywords.filter((k) => String(k).trim().toLowerCase() !== low);
  if (currentKeywords.length >= maxCount) return [...currentKeywords];
  return [...currentKeywords, clean];
}

export function formatVoiceEngineKo(engine                           )         {
  const key = String(engine || "").trim();
  if (key === "kokoro_sprite") return "Kokoro 신경망 음성 (오프라인)";
  if (key === "neural_cache") return "신경망 음성 (로컬 캐시)";
  if (key === "kokoro_api" || key === "edge_neural") return "신경망 음성 (서버)";
  if (key === "static_mp3") return "기본 원어민 음성";
  if (key === "android_neural_tts" || key === "android_tts" || key === "web_speech") return "기기 기본 음성";
  return "대기 중";
}

export function evaluateOtaCheckComparison(
  localVersionCode        ,
  remoteManifest                                                                                                                  ,
  apkVersionCode = 0
)                                                                                                                             {
  const remoteCode = Number(remoteManifest?.bundle_version_code || 0);
  const remoteName = String(remoteManifest?.bundle_version_name || "").trim();
  const minApk = Number(remoteManifest?.min_apk_version_code || 0);
  if (!Number.isFinite(remoteCode) || remoteCode <= 0 || !remoteName) {
    return { status: "invalid", remoteCode: 0, remoteName: "" };
  }
  if (apkVersionCode > 0 && minApk > apkVersionCode) {
    return { status: "apk_upgrade_required", remoteCode, remoteName };
  }
  if (remoteCode > Number(localVersionCode || 0)) {
    return { status: "update_available", remoteCode, remoteName };
  }
  return { status: "up_to_date", remoteCode, remoteName };
}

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
      messageKo: "관심 주제를 1개 이상 선택해 주세요",
    };
  }
  if (count < 12) {
    return {
      canStartApp: true,
      meetsRealExamMin12: false,
      messageKo: `${count}개 선택됨 (실전 시험은 최소 12개 권장)`,
    };
  }
  return {
    canStartApp: true,
    meetsRealExamMin12: true,
    messageKo: `${count}개 선택됨 (실전 12항목 기준 충족)`,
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
