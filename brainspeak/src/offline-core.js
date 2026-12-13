/**
 * BrainSpeak v3.0.0 Local Offline Standalone Core for GitHub Pages PWA & Android APK.
 * Preserves legacy `voxprep_offline_store_v21` -> `brainspeak_offline_store_v21` one-time migration (Hard Invariant #5).
 */

import { computeInlineWordDiff, computeWordMatchRatio, previewFsrsIntervals, wrapMeasuredMetric } from "./brainspeak-viewmodel.js";
import { handleOfflineScriptRequest } from "./offline-script-fallback.js";
const STORE_KEY = "brainspeak_offline_store_v21";
const LEGACY_STORE_KEY = "voxprep_offline_store_v21";
const DAY_MS = 86_400_000;
const W = [
  0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575,
  0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621,
];

function todayYmd() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function defaultStore() {
  const now = Date.now();
  return {
    profile: {
      profile_id: "owner_dogfooding",
      display_name: "Owner (BrainSpeak Standalone)",
      current_grade: "IM2",
      target_grade: "IH",
      default_difficulty: 5,
      exam_dday_ymd: "",
      selected_surveys: ["home", "family", "movies", "cafe", "music", "travel"],
      story_bank: [
        { title: "집 서재 안식처", topic: "home", reusable_topics: ["home", "staycation", "family"], reuse_rate_pct: 25, keywords: ["personal sanctuary", "quiet", "recharge"] },
        { title: "단골 동네 카페", topic: "cafe", reusable_topics: ["cafe", "staycation", "music"], reuse_rate_pct: 25, keywords: ["cozy", "iced americano", "weekend"] },
      ],
      mistake_patterns: ["한국어 직역", "문장 구조 단순화 필요", "롤플레이 대안 2개 필수"],
    },
    cards: [
      { card_id: "off-1", profile_id: "owner_dogfooding", expression: "I'm satisfied with", meaning_ko: "~에 만족한다", example_en: "I'm quite satisfied with my neighborhood.", source_tag: "OWNER_SEED", difficulty: 0, stability: 0, reps: 0, lapses: 0, phase: "new", due_at_ms: now, last_review_ms: now },
      { card_id: "off-2", profile_id: "owner_dogfooding", expression: "I prefer A over B", meaning_ko: "B보다 A를 더 선호한다", example_en: "I prefer streaming movies at home over theaters.", source_tag: "OWNER_SEED", difficulty: 0, stability: 0, reps: 0, lapses: 0, phase: "new", due_at_ms: now, last_review_ms: now },
      { card_id: "off-3", profile_id: "owner_dogfooding", expression: "take a rain check", meaning_ko: "다음으로 미루다", example_en: "Could we take a rain check on dinner tonight?", source_tag: "OWNER_SEED", difficulty: 0, stability: 0, reps: 0, lapses: 0, phase: "new", due_at_ms: now, last_review_ms: now },
      { card_id: "off-4", profile_id: "owner_dogfooding", expression: "feeling under the weather", meaning_ko: "컨디션이 안 좋다", example_en: "I've been feeling under the weather today.", source_tag: "OWNER_SEED", difficulty: 0, stability: 0, reps: 0, lapses: 0, phase: "new", due_at_ms: now, last_review_ms: now },
      { card_id: "off-5", profile_id: "owner_dogfooding", expression: "in charge of", meaning_ko: "~을 담당하다", example_en: "I'm usually in charge of cooking on weekends.", source_tag: "OWNER_SEED", difficulty: 0, stability: 0, reps: 0, lapses: 0, phase: "new", due_at_ms: now, last_review_ms: now },
      { card_id: "off-6", profile_id: "owner_dogfooding", expression: "personal sanctuary", meaning_ko: "나만의 안식처", example_en: "My study room feels like my personal sanctuary.", source_tag: "OWNER_SEED", difficulty: 0, stability: 0, reps: 0, lapses: 0, phase: "new", due_at_ms: now, last_review_ms: now },
    ],
    daily: {},
    sessions: {},
  };
}

let memoryStore = null;

function loadStore() {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (raw) { memoryStore = JSON.parse(raw); return memoryStore; }
    const legacy = window.localStorage.getItem(LEGACY_STORE_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && parsed.profile && Array.isArray(parsed.cards)) {
        window.localStorage.setItem(STORE_KEY, legacy);
        memoryStore = parsed;
        return parsed;
      }
    }
  } catch { /* ignore */ }
  if (memoryStore) return memoryStore;
  const fresh = defaultStore();
  saveStore(fresh);
  return fresh;
}

function saveStore(store) {
  memoryStore = store;
  try { window.localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch { /* ignore */ }
}

function stepFsrs5Offline(card, rating, nowMs) {
  const r = Math.max(1, Math.min(4, Number(rating)));
  let s = Number(card.stability || 0), d = Number(card.difficulty || 0);
  let reps = Number(card.reps || 0), lapses = Number(card.lapses || 0);
  if (reps === 0) {
    s = W[r - 1];
    d = Math.max(1, Math.min(10, W[4] - Math.exp(W[5] * (r - 1)) + 1));
  } else {
    const elapsed = Math.max(0, (nowMs - Number(card.last_review_ms || nowMs)) / DAY_MS);
    const ret = Math.pow(1 + (19 / 81) * (elapsed / Math.max(0.1, s)), -0.5);
    d = Math.max(1, Math.min(10, d - W[6] * (r - 3)));
    if (r === 1) {
      lapses += 1;
      s = Math.max(0.1, W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - ret)));
    } else {
      const hard = r === 2 ? W[15] : 1.0, easy = r === 4 ? W[16] : 1.0;
      s = s * (Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - ret)) - 1) * hard * easy + 1);
    }
  }
  reps += 1;
  const days = r === 1 ? 0 : (r === 2 && reps === 1 ? 1 : Math.max(1, Math.round((s / (19 / 81)) * (Math.pow(0.9, -2) - 1))));
  const updated = {
    ...card,
    difficulty: Math.round(d * 10000) / 10000,
    stability: Math.round(s * 10000) / 10000,
    reps,
    lapses,
    phase: r === 1 ? "relearning" : "review",
    due_at_ms: nowMs + (days > 0 ? days * DAY_MS : 600_000),
    last_review_ms: nowMs,
  };
  return { ...updated, interval_preview: previewFsrsIntervals(updated, nowMs), _scheduled_label: days > 0 ? `${days}d` : "10m" };
}

function recordDaily(store, { sentences = 0, patterns = 0, reviews = 0, mocks = 0 }) {
  const ymd = todayYmd();
  const cur = store.daily[ymd] || { date_ymd: ymd, sentences_spoken: 0, patterns_done: 0, reviews_done: 0, mocks_done: 0, star_stamps: 0 };
  cur.sentences_spoken += sentences; cur.patterns_done += patterns;
  cur.reviews_done += reviews; cur.mocks_done += mocks;
  cur.star_stamps = Math.min(10, cur.reviews_done + cur.patterns_done * 2 + cur.mocks_done * 4 + Math.floor(cur.sentences_spoken / 3));
  store.daily[ymd] = cur;
}

function buildProgressSummary(store) {
  const ymd = todayYmd();
  const row = store.daily[ymd] || { sentences_spoken: 0, patterns_done: 0, reviews_done: 0, mocks_done: 0, star_stamps: 0 };
  let lv1 = 0, lv2 = 0, lv3 = 0, lv4 = 0;
  for (const c of store.cards) {
    if (c.phase === "new" || c.reps === 0) lv1 += 1;
    else if (c.phase === "learning" || c.phase === "relearning") lv2 += 1;
    else if (c.stability >= 21 && c.reps >= 3) lv4 += 1;
    else lv3 += 1;
  }
  const total = store.cards.length;
  const overall = total > 0 ? Math.round(((lv2 * 0.35 + lv3 * 0.75 + lv4) / total) * 1000) / 10 : 0;
  const units = row.reviews_done + row.patterns_done * 2 + row.mocks_done * 4 + Math.floor(row.sentences_spoken / 3);
  const todayPct = Math.round(Math.min(100, (units / 10) * 100) * 10) / 10;
  const dailyRows = Object.values(store.daily).sort((a, b) => String(b.date_ymd).localeCompare(String(a.date_ymd)));
  const activeDays = dailyRows.filter((r) => r.sentences_spoken + r.reviews_done + r.patterns_done + r.mocks_done > 0).length;
  return {
    today_ymd: ymd, today_progress_pct: todayPct, overall_progress_pct: overall,
    star_stamps: Math.min(10, Math.max(row.star_stamps || 0, Math.floor(todayPct / 10))), star_slots_total: 10,
    daily_sentence_goal: 30, today_sentences_spoken: row.sentences_spoken, today_reviews_done: row.reviews_done,
    today_patterns_done: row.patterns_done, today_mocks_done: row.mocks_done,
    challenge_14d_active_days: Math.min(14, activeDays), challenge_14d_target: 14, streak_days: activeDays > 0 ? 1 : 0,
    mastery: { total, lv1_new: lv1, lv2_learning: lv2, lv3_review: lv3, lv4_mastered: lv4 },
    history_7d: dailyRows.slice(0, 7), history_14d: dailyRows.slice(0, 14),
  };
}

const OFFLINE_QUESTIONS = [
  { question_id: "Q01", combo_type: "warmup", combo_role: "intro", topic: "intro", prompt_en: "Let's start the interview now. Tell me a little bit about yourself.", prompt_hint_ko: "Q1 자기소개 (실전 채점 반영 · 45초 담백한 소개)", expected_tense: "present" },
  { question_id: "Q02", combo_type: "survey", combo_role: "description", topic: "home", prompt_en: "Tell me about the home you currently live in and your favorite room.", prompt_hint_ko: "집 묘사 + 최애 방(personal sanctuary)", expected_tense: "present" },
  { question_id: "Q03", combo_type: "survey", combo_role: "routine", topic: "home", prompt_en: "What do you usually do at home on weekends?", prompt_hint_ko: "주말 집 일상 루틴", expected_tense: "present" },
  { question_id: "Q04", combo_type: "survey", combo_role: "past", topic: "home", prompt_en: "Tell me about a memorable event that happened at home recently.", prompt_hint_ko: "최근 집에서 있었던 기억에 남는 일(과거 시제)", expected_tense: "past" },
  { question_id: "Q05", combo_type: "survey", combo_role: "description", topic: "cafe", prompt_en: "Describe your favorite coffee shop and its atmosphere.", prompt_hint_ko: "단골 카페 분위기 묘사", expected_tense: "present" },
  { question_id: "Q06", combo_type: "survey", combo_role: "routine", topic: "cafe", prompt_en: "What do you typically order or do when visiting a cafe?", prompt_hint_ko: "평소 카페 주문 및 휴식 루틴", expected_tense: "present" },
  { question_id: "Q07", combo_type: "survey", combo_role: "past", topic: "cafe", prompt_en: "Tell me about a memorable recent visit to a cafe.", prompt_hint_ko: "최근 카페 방문 에피소드(과거 시제)", expected_tense: "past" },
  { question_id: "Q08", combo_type: "unexpected", combo_role: "description", topic: "technology", prompt_en: "What smart devices do you rely on most in your daily life?", prompt_hint_ko: "돌발(기술): 가장 자주 쓰는 기기 묘사", expected_tense: "present" },
  { question_id: "Q09", combo_type: "unexpected", combo_role: "routine", topic: "technology", prompt_en: "How do you use smartphones to manage your schedule?", prompt_hint_ko: "돌발(기술): 일정 관리 루틴", expected_tense: "present" },
  { question_id: "Q10", combo_type: "unexpected", combo_role: "past", topic: "technology", prompt_en: "Tell me about a time a device stopped working when you needed it.", prompt_hint_ko: "돌발(기술): 기기 먹통 해결 경험", expected_tense: "past" },
  { question_id: "Q11", combo_type: "roleplay", combo_role: "rp_ask", topic: "roleplay", prompt_en: "You want to reserve a table at a restaurant. Ask three or four questions.", prompt_hint_ko: "Q11: 인사 + 질문 3~4개 + 마무리", expected_tense: "present" },
  { question_id: "Q12", combo_type: "roleplay", combo_role: "rp_problem", topic: "roleplay", prompt_en: "You feel under the weather and cannot make dinner tonight. Explain, apologize, and suggest two alternatives.", prompt_hint_ko: "Q12 4-Slot: 문제·사과·대안2개·확인", expected_tense: "present" },
  { question_id: "Q13", combo_type: "roleplay", combo_role: "rp_past", topic: "roleplay", prompt_en: "Have you ever canceled an important plan at the last minute? What happened?", prompt_hint_ko: "Q13: 약속 변경 실제 과거 경험", expected_tense: "past" },
  { question_id: "Q14", combo_type: "advanced", combo_role: "compare", topic: "advanced", prompt_en: "Compare how families spend free time today versus when you were a child.", prompt_hint_ko: "Q14: 과거 vs 현재 가족 여가 비교", expected_tense: "mixed" },
  { question_id: "Q15", combo_type: "advanced", combo_role: "issue", topic: "advanced", prompt_en: "How have AI tools and remote work reshaped daily routines, and what is your stance?", prompt_hint_ko: "Q15: AI·원격근무 이슈 양면 논증", expected_tense: "mixed" },
];

const OFFLINE_PATTERNS = [
  { pattern_id: "pat_il_01", grade_band: "IL", category: "선호·취향", chunk_en: "I'm really into [noun / -ing]", meaning_ko: "~에 푹 빠져 있다", learn_tip_ko: "I like 대체 청크", practice_sentence_en: "I'm really into watching sci-fi movies on weekends.", apply_prompt_en: "Describe your favorite hobby.", apply_cue_ko: "주말에 푹 빠져 있는 취미를 말해보세요" },
  { pattern_id: "pat_im1_01", grade_band: "IM1", category: "비교·선호", chunk_en: "I prefer [A] over [B] because ...", meaning_ko: "B보다 A를 더 선호한다", learn_tip_ko: "비교 질문 핵심 패턴", practice_sentence_en: "I prefer streaming movies at home over going to crowded theaters.", apply_prompt_en: "Compare two ways you relax.", apply_cue_ko: "극장보다 집에서 영화 보는 것을 더 선호한다고 말해보세요" },
  { pattern_id: "pat_im2_01", grade_band: "IM2", category: "롤플레이", chunk_en: "I hate to do this, but could we take a rain check?", meaning_ko: "미안하지만 다음으로 미룰 수 있을까?", learn_tip_ko: "Q12 약속 변경 필수 표현", practice_sentence_en: "I hate to do this, but I'm feeling under the weather—could we take a rain check?", apply_prompt_en: "Reschedule a dinner plan politely.", apply_cue_ko: "오늘 저녁 약속을 다음으로 미루자고 정중히 사과해보세요" },
  { pattern_id: "pat_im3_02", grade_band: "IM3", category: "스트레스 해소", chunk_en: "It really helps me unwind and recharge my batteries", meaning_ko: "긴장을 풀고 재충전하는 데 큰 도움이 된다", learn_tip_ko: "do stress release 직역 교정", practice_sentence_en: "Going for an evening jog really helps me unwind and recharge my batteries.", apply_prompt_en: "Explain how your hobby relieves stress.", apply_cue_ko: "저녁 산책이 재충전에 큰 도움이 된다고 말해보세요" },
  { pattern_id: "pat_ih_01", grade_band: "IH", category: "돌발 해결", chunk_en: "At first I panicked a little, so I ended up ...", meaning_ko: "처음엔 당황해서 결국 ~하게 되었다", learn_tip_ko: "돌발 문제 해결 흐름 연결", practice_sentence_en: "At first I panicked a little, so I ended up taking a shuttle bus.", apply_prompt_en: "Describe how you handled an unexpected problem.", apply_cue_ko: "처음엔 당황했지만 셔틀버스를 타고 해결했다고 말해보세요" },
  { pattern_id: "pat_al_01", grade_band: "AL", category: "고급 마무리", chunk_en: "All things considered, it turned out to be a blessing in disguise", meaning_ko: "결국 전화위복이 되었다", learn_tip_ko: "AL 고득점 교훈 마무리", practice_sentence_en: "We missed our ferry, but all things considered, it turned out to be a blessing in disguise.", apply_prompt_en: "Wrap up a mishap story positively.", apply_cue_ko: "배편을 놓쳤지만 결과적으로 전화위복이 되었다고 마무리해보세요" },
];

function offlineRuleRubric(txt, expectedTense, comboType, targetGrade, kLiteralCount, now) {
  const clean = String(txt || "").trim();
  const wc = clean ? clean.split(/\s+/).length : 0;
  if (wc === 0) {
    return {
      composite: null,
      fillerCount: null,
      fact: {
        F_function: { label_ko: "과제 수행", metric: wrapMeasuredMetric(null, "offline_rule") },
        A_accuracy: { label_ko: "정확성", metric: wrapMeasuredMetric(null, "offline_rule") },
        C_content_context: { label_ko: "맥락", metric: wrapMeasuredMetric(null, "offline_rule") },
        T_text_type: { label_ko: "문단 구성", metric: wrapMeasuredMetric(null, "offline_rule") },
      },
    };
  }
  const minWordsMap = { IL: 25, IM1: 40, IM2: 55, IM3: 70, IH: 95, AL: 120 };
  const minWords = minWordsMap[targetGrade] || 95;
  const textTypeScore = Math.round(Math.min(100, (wc / minWords) * 85) * 10) / 10;

  const hasPast = /\b(was|were|went|had|did|made|took|visited|watched|decided|happened|\w+ed)\b/i.test(clean);
  const hasPres = /\b(am|is|are|usually|always|prefer|enjoy|like|live|work)\b/i.test(clean);
  const tenseHits = expectedTense === "past" ? hasPast : expectedTense === "present" ? hasPres : hasPast || hasPres;
  const accScore = Math.max(0, Math.min(100, (tenseHits ? 85 : 50) - kLiteralCount * 15));

  let funcVal = null;
  if (comboType === "roleplay") {
    const rp = offlineRoleplayCheck(clean.includes("?") && !/sorry/i.test(clean) ? "Q11_ASK" : "Q12_PROBLEM", clean);
    const vals = Object.values(rp.detected_slots || {});
    if (vals.length) funcVal = Math.round((vals.filter(Boolean).length / vals.length) * 1000) / 10;
  }

  const measured = [textTypeScore, accScore, ...(funcVal !== null ? [funcVal] : [])];
  const composite = Math.round((measured.reduce((a, b) => a + b, 0) / measured.length) * 10) / 10;
  const fillers = (clean.match(/\b(um+|uh+|er+|hmm+|well|actually|you know|honestly|kind of|sort of)\b/gi) || []).length;

  return {
    composite,
    fillerCount: fillers,
    fact: {
      F_function: { label_ko: "과제 수행", metric: wrapMeasuredMetric(funcVal, "offline_rule", funcVal !== null ? now : null) },
      A_accuracy: { label_ko: "정확성", metric: wrapMeasuredMetric(accScore, "offline_rule", now) },
      C_content_context: { label_ko: "맥락", metric: wrapMeasuredMetric(null, "offline_rule") },
      T_text_type: { label_ko: "문단 구성", metric: wrapMeasuredMetric(textTypeScore, "offline_rule", now) },
    },
  };
}
function offlineRewrite(text, targetGrade) {
  const raw = String(text || "");
  const simple = raw
    .replace(/go to company/gi, "commute to work")
    .replace(/do stress release/gi, "unwind")
    .replace(/body condition is not good/gi, "feeling under the weather")
    .replace(/cancel our appointment/gi, "reschedule our plans");
  const kHits = (raw.match(/go to company|stress release|body condition|appointment/gi) || []).length;
  const tags = kHits > 0 ? ["K-LITERAL"] : [];
  return {
    tags,
    kHits,
    step1: simple || "I enjoy spending quiet time at home on weekends.",
    step2: `Honestly, ${simple || "my room feels like my personal sanctuary"}, which fits ${targetGrade || "IH"} storytelling.`,
  };
}

function offlineRoleplayCheck(kind, transcript) {
  const low = String(transcript || "").toLowerCase();
  if (!low.trim()) return { status: "UNAVAILABLE", passed: false, detected_slots: {}, reason_codes: ["TRANSCRIPT_UNAVAILABLE"] };
  if (kind === "Q11_ASK") {
    const qMarks = (low.match(/\?/g) || []).length;
    const greeting = /hi|hello|calling/i.test(low);
    const closing = /thank|bye/i.test(low);
    const passed = greeting && qMarks >= 2 && closing;
    return { status: "MEASURED", passed, detected_slots: { greeting, enough_questions: qMarks >= 2, closing }, reason_codes: passed ? [] : ["INSUFFICIENT_QUESTIONS"] };
  }
  const problem_explanation = /can't|cannot|under the weather|sick|urgent|problem/i.test(low);
  const apology = /sorry|apologize|unfortunately/i.test(low);
  const alternatives = /or maybe|instead|another option|reschedule|friday/i.test(low);
  const confirmation_ask = /work for you|let me know|sound|what do you think|\?/i.test(low);
  const passed = problem_explanation && apology && alternatives && confirmation_ask;
  return { status: "MEASURED", passed, detected_slots: { problem_explanation, apology, alternatives, confirmation_ask }, reason_codes: passed ? [] : ["MISSING_REQUIRED_SLOT"] };
}

export function handleOfflineApiRequest(path, opts = {}) {
  const store = loadStore();
  const method = String(opts.method || "GET").toUpperCase();
  let body = {};
  if (opts.body instanceof FormData) {
    for (const [k, v] of opts.body.entries()) if (typeof v === "string") body[k] = v;
  } else if (opts.body && typeof opts.body === "string") {
    body = JSON.parse(opts.body);
  }
  const now = Date.now();

  if (path === "/api/v1/health") {
    return {
      status: "ok", version: "3.2.0-standalone", build: 320, schema_version: 3, llm_endpoint_configured: false, offline_standalone: true,
      pipeline_diagnostics: {
        stt: { installed: false, available: false, engine: "browser_speech_only", status: "UNAVAILABLE" },
        llm: { configured: false, available: false, engine: "RULE_BASED", model: "offline-js-v3" },
        dsp: { engine: "client_waveform", status: "READY" },
        gop: { engine: "none", status: "UNAVAILABLE" },
        tts: { engine: "os_native_tts", status: "READY" },
      },
    };
  }
  if (path === "/api/v1/capabilities") {
    return {
      version: "3.2.0-standalone", build: 320,
      capabilities: {
        stt: { available: false, status: "UNAVAILABLE", probed: true, engine: "browser_speech_only", word_timestamps: false },
        llm: { available: false, status: "UNAVAILABLE", probed: false, engine: "RULE_BASED", model: "offline-js-v3" },
        tts: { available: true, neural_available: false, status: "UNAVAILABLE", probed: false, engine: "browser_speech_fallback" },
        gop: { available: false, status: "UNAVAILABLE", probed: true, engine: "none", reason: "WAV2VEC2_GOP_EXCLUDED_V3" },
        sync: { available: false, status: "UNAVAILABLE", probed: true, mode: "local_idb_outbox_queued" },
      },
    };
  }
  if (path.startsWith("/api/v1/profile/") && method === "GET") return store.profile;
  if (path === "/api/v1/profile" && method === "PUT") { store.profile = { ...store.profile, ...body }; saveStore(store); return store.profile; }
  if (path.startsWith("/api/v1/progress/") && method === "GET") return buildProgressSummary(store);
  if (path === "/api/v1/progress/record" && method === "POST") {
    recordDaily(store, { sentences: Number(body.sentences_delta || 0), patterns: Number(body.patterns_delta || 0), reviews: Number(body.reviews_delta || 0), mocks: Number(body.mocks_delta || 0) });
    saveStore(store); return buildProgressSummary(store);
  }
  if (path.startsWith("/api/v1/cards/") && path.endsWith("/restore") && method === "POST") {
    const cid = path.split("/")[4];
    const idx = store.cards.findIndex((c) => c.card_id === cid);
    if (idx < 0) throw new Error("Card not found offline");
    const restored = { ...store.cards[idx], ...body };
    restored.interval_preview = previewFsrsIntervals(restored, now);
    store.cards[idx] = restored; saveStore(store);
    return { card: restored, restored: true };
  }
  if (path.startsWith("/api/v1/cards/") && path.endsWith("/review") && method === "POST") {
    const cid = path.split("/")[4];
    const idx = store.cards.findIndex((c) => c.card_id === cid);
    if (idx < 0) throw new Error("Card not found offline");
    const prev = { ...store.cards[idx] };
    const updated = stepFsrs5Offline(prev, body.rating, now);
    const label = updated._scheduled_label; delete updated._scheduled_label;
    store.cards[idx] = updated; recordDaily(store, { reviews: 1, sentences: 1 }); saveStore(store);
    return { card: updated, previous_snapshot: prev, scheduled_label: label, leech_severity: updated.lapses >= 4 ? "warning" : "healthy" };
  }
  if (path.startsWith("/api/v1/cards/") && method === "GET") return store.cards.map((c) => ({ ...c, interval_preview: previewFsrsIntervals(c, now) }));
  if (path === "/api/v1/cards" && method === "POST") {
    const card = { card_id: `off-${now}`, profile_id: store.profile.profile_id, expression: body.expression, meaning_ko: body.meaning_ko, example_en: body.example_en || "", source_tag: body.source_tag || "OFFLINE_ADDED", difficulty: 0, stability: 0, reps: 0, lapses: 0, phase: "new", due_at_ms: now, last_review_ms: now };
    store.cards.push(card); saveStore(store); return { ...card, interval_preview: previewFsrsIntervals(card, now) };
  }
  if (path === "/api/v1/decks/weakness-7d") {
    const cards = store.cards.map((c) => ({ ...c, interval_preview: previewFsrsIntervals(c, now) }));
    return { profile_id: store.profile.profile_id, added_from_recent_sessions: 0, deck_count: cards.length, cards };
  }
  if (path === "/api/v1/exams/start" && method === "POST") {
    const diff = Number(body.initial_difficulty || 5);
    const total = diff <= 2 ? 12 : 15;
    const sid = `off-sess-${now}`;
    const sess = { session_id: sid, total_questions: total, state: { phase: "PLAYING_PROMPT", current_question_no: 1, initial_difficulty: diff, adjusted_difficulty: null, prompt_finished_at_ms: null, replay_used_for_current: false }, current_question: OFFLINE_QUESTIONS[0], answers: [] };
    store.sessions[sid] = sess; saveStore(store); return sess;
  }
  if (path.startsWith("/api/v1/exams/") && path.endsWith("/prompt-finished")) {
    const sid = path.split("/")[4]; const sess = store.sessions[sid];
    if (sess) { sess.state.phase = "RECORDING"; sess.state.prompt_finished_at_ms = now; saveStore(store); return sess; }
  }
  if (path.startsWith("/api/v1/exams/") && path.endsWith("/replay")) {
    const sid = path.split("/")[4]; const sess = store.sessions[sid];
    if (sess) { sess.state.replay_used_for_current = true; sess.state.phase = "PLAYING_PROMPT"; saveStore(store); return sess; }
  }
  if (path.startsWith("/api/v1/exams/") && path.endsWith("/q7-gate")) {
    const sid = path.split("/")[4]; const sess = store.sessions[sid];
    if (sess) {
      const nextDiff = Number(body.new_difficulty || sess.state.initial_difficulty);
      sess.state.adjusted_difficulty = nextDiff;
      sess.total_questions = nextDiff <= 2 ? 12 : 15;
      sess.state.current_question_no = 8;
      sess.state.phase = "PLAYING_PROMPT";
      sess.current_question = OFFLINE_QUESTIONS[7];
      saveStore(store); return sess;
    }
  }
  if (path.startsWith("/api/v1/exams/") && path.endsWith("/answer")) {
    const sid = path.split("/")[4]; const sess = store.sessions[sid];
    const txt = String(body.transcript || "").trim();
    const wc = txt ? txt.split(/\s+/).length : 0;
    const dur = Number(body.duration_s || 0);
    const wpm = dur > 0 && wc > 0 ? Math.round((wc / dur) * 60) : null;
    const rw = offlineRewrite(txt, body.target_grade);
    const qNo = sess ? sess.state.current_question_no : 1;
    const curQ = OFFLINE_QUESTIONS[qNo - 1] || OFFLINE_QUESTIONS[0];
    const rubric = offlineRuleRubric(txt, curQ.expected_tense, curQ.combo_type, body.target_grade || "IH", rw.kHits, now);
    const report = {
      question_no: qNo, engine: "RULE_BASED", model_version: "offline-js-v3", degraded: ["QUALITATIVE_LLM_DISCOURSE"],
      overall_grade_band: null, word_count: wc, wpm, composite_score: rubric.composite,
      question_prompt_en: curQ.prompt_en, question_hint_ko: curQ.prompt_hint_ko,
      inline_diff: computeInlineWordDiff(txt, rw.step1), target_inline_diff: computeInlineWordDiff(txt, rw.step2),
      fluency_metrics: { wpm: wrapMeasuredMetric(wpm, "offline_timer", wpm !== null ? now : null), pauses_over_1s: wrapMeasuredMetric(null, "offline_rule"), filler_count: wrapMeasuredMetric(rubric.fillerCount, "offline_rule", rubric.fillerCount !== null ? now : null), word_match_ratio: wrapMeasuredMetric(null, "offline_rule"), gop: wrapMeasuredMetric(null, "wav2vec2_excluded_v3") },
      fact_rubric: rubric.fact,
      extracted_expressions: [{ expression: "take a rain check", meaning_ko: "약속을 다음으로 미루다", example_en: "Could we take a rain check on dinner?" }],
      step1_simple_rewrite: rw.step1, step2_target_rewrite: rw.step2,
    };
    if (sess) {
      sess.answers.push({ session_id: sid, question_no: qNo, has_audio: false, transcript: txt, report });
      if (qNo === 7 && sess.state.adjusted_difficulty === null) {
        sess.state.phase = "Q7_GATE";
      } else if (qNo >= sess.total_questions) {
        sess.state.phase = "COMPLETED";
      } else {
        sess.state.current_question_no = qNo + 1; sess.state.phase = "PLAYING_PROMPT"; sess.state.replay_used_for_current = false; sess.current_question = OFFLINE_QUESTIONS[qNo];
      }
      recordDaily(store, { sentences: Math.max(1, wc > 0 ? 2 : 0), mocks: sess.state.phase === "COMPLETED" ? 1 : 0 });
      saveStore(store);
      return { ...sess, audio_retry_required: false, last_answer_report: report };
    }
  }
  if (path.startsWith("/api/v1/exams/") && path.endsWith("/report")) {
    const sid = path.split("/")[4]; const sess = store.sessions[sid] || { total_questions: 15, answers: [] };
    return { session_id: sid, phase: sess.state?.phase || "COMPLETED", total_questions: sess.total_questions, answered_count: sess.answers.length, overall_grade_band: null, engines_used: ["RULE_BASED"], degraded: ["QUALITATIVE_LLM_DISCOURSE"], grade_notice: "오프라인 규칙 루브릭 진단 [source: rule] (예상 등급 미산출)", metrics_summary: { avg_wpm: null, off_topic_warnings: 0 }, answers: sess.answers };
  }
  if (path === "/api/v1/diagnostics/fast10") {
    const ans = body.answers || [];
    const avgWc = Math.round(ans.reduce((a, b) => a + (String(b.transcript || "").trim().split(/\s+/).filter(Boolean).length), 0) / Math.max(1, ans.length));
    const rp = offlineRoleplayCheck("Q12_PROBLEM", ans[2]?.transcript || "");
    const slotVals = Object.values(rp.detected_slots || {});
    const appScore = slotVals.length ? Math.round((slotVals.filter(Boolean).length / slotVals.length) * 100) : null;
    recordDaily(store, { sentences: 6, mocks: 1 }); saveStore(store);
    return { engine: "RULE_BASED", source: "rule", overall_grade_band: null, avg_word_count: avgWc, roleplay_passed: rp.passed, recommendation: { recommended_difficulty: avgWc >= 45 && rp.passed ? 5 : 3, recommended_question_count: 15, difficulty_guidance_ko: avgWc >= 45 ? "5-5 권장 (IM3~IH 구간)" : "3-3 권장 (IL~IM1 구간)" }, cafp_summary: { C_correctness: { label_ko: "정확성", score: null, status: "UNAVAILABLE", source: "offline_rule" }, A_appropriateness: { label_ko: "적절성", score: appScore, status: appScore !== null ? "MEASURED" : "UNAVAILABLE", source: "offline_rule" }, F_fluency: { label_ko: "유창성", score: null, status: "UNAVAILABLE", source: "offline_rule" }, P_pronunciation: { label_ko: "발음·억양", score: null, status: "UNAVAILABLE", source: "offline_rule" } } };
  }
  if (path === "/api/v1/drills/patterns/evaluate-voice") {
    const spoken = String(body.transcript || "").trim();
    const target = String(body.target_sentence || body.target_text || "").trim();
    const stepNo = Number(body.step_no || 2);
    const matchPct = stepNo === 2 ? computeWordMatchRatio(target, spoken) : null;
    const passed = stepNo === 3 ? spoken.split(/\s+/).filter(Boolean).length >= 4 : matchPct !== null && matchPct >= 60;
    recordDaily(store, { sentences: spoken ? 1 : 0, patterns: stepNo === 3 && passed ? 1 : 0 }); saveStore(store);
    return { pattern_id: body.pattern_id, step_no: stepNo, transcript: spoken, passed, fluency_metrics: { word_match_ratio: wrapMeasuredMetric(matchPct, "offline_rule", matchPct !== null ? now : null), gop: wrapMeasuredMetric(null, "offline_rule") }, inline_diff: stepNo === 2 && spoken ? computeInlineWordDiff(target, spoken) : [] };
  }
  if (path === "/api/v1/drills/roleplay/followup") {
    const rp = offlineRoleplayCheck(body.question_kind, body.transcript);
    return { validation: rp, eva_followup_en: rp.passed ? "Thanks for letting me know! Option two sounds great—should we meet at 7 PM?" : "Friday doesn't work for me—could you suggest a second backup option?", coach_hint_ko: rp.passed ? "상대가 수락했습니다. 시간과 장소를 확정하세요." : "사과와 두 번째 대안을 덧붙여 말해보세요." };
  }
  if (path === "/api/v1/drills/roleplay") return offlineRoleplayCheck(body.question_kind, body.transcript);
  if (path === "/api/v1/drills/story-from-text") {
    const kw = (String(body.raw_text || "").match(/[A-Za-z가-힣]{3,}/g) || ["weekend", "cafe", "unwind"]).slice(0, 4);
    const title = body.title || "Personal Story";
    const topics = ["cafe", "staycation", "home"];
    const entry = { title, topic: "cafe", reusable_topics: topics, reuse_rate_pct: 25, keywords: kw };
    store.profile.story_bank.push(entry); saveStore(store);
    const combo = [{ step: 1, topic: "cafe", combo_role: "description", expected_tense: "present", prompt_en: `Describe '${title}'.`, prompt_hint_ko: "현재 시제 묘사" }, { step: 2, topic: "cafe", combo_role: "routine", expected_tense: "present", prompt_en: `Explain your routine around '${title}'.`, prompt_hint_ko: "평소 루틴" }, { step: 3, topic: "cafe", combo_role: "past", expected_tense: "past", prompt_en: `Share a memorable episode with '${title}'.`, prompt_hint_ko: "과거 에피소드" }];
    return { detected_topic: "cafe", reusable_topics: topics, covered_topic_count: 3, total_survey_topics: 12, reuse_rate_pct: 25, extracted_keywords: kw, saved_to_profile: true, story_entry: entry, custom_3combo: combo, multi_topic_combos: { cafe: combo, staycation: combo, home: combo } };
  }
  if (path === "/api/v1/drills/shadowing") {
    const words = String(body.text || "").split(/\s+/).filter(Boolean);
    return { tts: { mode: "os_native_tts" }, audio_url: null, stress_tokens: words.map((w) => ({ word: w, stressed: w.length >= 4 })), word_tokens: words.map((w, i) => ({ index: i, word: w, clean_word: w.replace(/[^A-Za-z']/g, ""), stressed: w.length >= 4 })), gop_status: "UNAVAILABLE", gop_disclosure_ko: "GOP 미탑재 (UNAVAILABLE)" };
  }
  if (path.startsWith("/api/v1/drills/patterns")) {
    const m = path.match(/grade=([A-Z0-9]+)/);
    return m ? OFFLINE_PATTERNS.filter((p) => p.grade_band === m[1]) : OFFLINE_PATTERNS;
  }
  if (path === "/api/v1/drills/phoneme-pairs") {
    return { gop_engine_status: "UNAVAILABLE", gop_disclosure_ko: "오프라인 모드: GOP=UNAVAILABLE", minimal_pairs: [{ pair_id: "mp_rl", contrast_label: "R vs L", phoneme_pair: "/r/-/l/", word_a: "right", word_b: "light", ipa_a: "/raɪt/", ipa_b: "/laɪt/", mouth_tip_ko: "혀끝 위치 대조", drill_sentence_en: "Turn right at the bright red light." }], fillers_and_reactions: [{ item_id: "fil_01", kind: "opening", phrase_en: "Well, to be honest, ...", meaning_ko: "솔직히 말하면", usage_example_en: "Well, to be honest, I'm a homebody." }] };
  }
  if (path === "/api/v1/presets/surveys") return { gukrul: { topics: store.profile.selected_surveys }, fast10_prompts: OFFLINE_QUESTIONS.slice(1, 4), total_bank_questions: 220 };
  if (path.startsWith("/api/v1/scripts/")) return handleOfflineScriptRequest(path, body, store, saveStore);
  if (path.endsWith("/export") && path.startsWith("/api/v1/profile/")) return { schema_version: 1, app_version: "3.2.0-standalone", exported_at_ms: Date.now(), profile: store.profile, cards: store.cards };
  if (path.endsWith("/import") && path.startsWith("/api/v1/profile/")) {
    if (body.profile && typeof body.profile === "object") store.profile = { ...store.profile, ...body.profile };
    let imported = 0;
    for (const c of (body.cards || []).slice(0, 500)) {
      if (!c?.expression || !c?.meaning_ko || store.cards.some((x) => x.expression.toLowerCase() === String(c.expression).toLowerCase())) continue;
      store.cards.push({ card_id: `imp-${Date.now()}-${imported++}`, expression: String(c.expression), meaning_ko: String(c.meaning_ko), example_en: String(c.example_en || ""), source_tag: String(c.source_tag || "IMPORTED"), difficulty: 5, stability: 0, reps: 0, lapses: 0, phase: "new", due_at_ms: Date.now(), last_review_ms: Date.now() });
    }
    saveStore(store);
    return { ok: true, profile_id: store.profile.profile_id || "owner_dogfooding", imported_cards: imported, story_count: (store.profile.story_bank || []).length };
  }
  if (path === "/api/v1/notices") return { filename: "THIRD_PARTY_NOTICES.md", content: "BrainSpeak v3.2.0 Standalone Mode — ACTFL/LTI 비제휴 독자 Clean-Room SW · BrainDeck FSRS-5 19-param parity." };
  throw new Error("오프라인 자립 모드에서 지원되지 않는 원격 요청입니다.");
}
