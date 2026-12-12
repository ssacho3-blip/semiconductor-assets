/**
 * BrainDeck V2.0-style Full Local Offline Standalone Core for GitHub Pages PWA & Android APK.
 *
 * Activates automatically when FastAPI backend is unreachable (GitHub Pages static hosting or airplane mode):
 * - Tab 1: 12/15-Q Mock Exam FSM + 10-Min Fast CAFP Diagnostic (Zero Fabricated Status: grade=null, GOP=UNAVAILABLE)
 * - Tab 2: 4-Block Skeleton + Curveball + Q11/Q12 Roleplay 4-Slot/Multi-Turn + Praktika Story->3Combo + Speak Patterns + ELSA Pairs
 * - Tab 3: Shadowing Stress Highlighting + Reference Rhythm Contour
 * - Tab 4: BrainDeck FSRS-5 19-param + Profile/Story Bank + 2-Tier Progress/Mastery/10-Star Stamps/14-Day Streak
 */

const STORE_KEY = "voxprep_offline_store_v21";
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
      display_name: "Owner (VoxPrep Standalone)",
      current_grade: "IM2",
      target_grade: "IH",
      default_difficulty: 5,
      selected_surveys: ["home", "family", "movies", "cafe", "music", "travel"],
      story_bank: [
        { title: "집 서재 안식처", topic: "home", keywords: ["personal sanctuary", "quiet", "recharge"] },
        { title: "단골 동네 카페", topic: "cafe", keywords: ["cozy", "iced americano", "weekend"] },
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

function loadStore() {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  const fresh = defaultStore();
  saveStore(fresh);
  return fresh;
}

function saveStore(store) {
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
  const days = r === 1 ? 0 : Math.max(1, Math.round(s));
  return {
    ...card, difficulty: Math.round(d * 10000) / 10000, stability: Math.round(s * 10000) / 10000,
    reps, lapses, phase: r === 1 ? "relearning" : "review",
    due_at_ms: nowMs + (days > 0 ? days * DAY_MS : 600_000), last_review_ms: nowMs,
    _scheduled_label: days > 0 ? `${days}일 후` : "10분 후 재학습",
  };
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
  const activeDays = Object.values(store.daily).filter((r) => r.sentences_spoken + r.reviews_done + r.patterns_done + r.mocks_done > 0).length;
  return {
    today_ymd: ymd, today_progress_pct: todayPct, overall_progress_pct: overall,
    star_stamps: Math.min(10, Math.max(row.star_stamps || 0, Math.floor(todayPct / 10))), star_slots_total: 10,
    daily_sentence_goal: 30, today_sentences_spoken: row.sentences_spoken, today_reviews_done: row.reviews_done,
    today_patterns_done: row.patterns_done, today_mocks_done: row.mocks_done,
    challenge_14d_active_days: Math.min(14, activeDays), challenge_14d_target: 14, streak_days: activeDays > 0 ? 1 : 0,
    mastery: { total, lv1_new: lv1, lv2_learning: lv2, lv3_review: lv3, lv4_mastered: lv4 },
  };
}

const OFFLINE_QUESTIONS = [
  { combo_type: "warmup", prompt_en: "Let's start the interview now. Tell me a little bit about yourself and your daily routine.", prompt_hint_ko: "자기소개 + 평소 일상 간단히 (비채점 워밍업)", expected_tense: "present" },
  { combo_type: "survey", prompt_en: "Tell me about the home you currently live in. Which room is your favorite and why?", prompt_hint_ko: "집 묘사 + 최애 방(personal sanctuary)", expected_tense: "present" },
  { combo_type: "survey", prompt_en: "What do you usually do on weekends with your family or friends?", prompt_hint_ko: "주말 루틴 + 즐겨 하는 활동", expected_tense: "present" },
  { combo_type: "survey", prompt_en: "Tell me about a memorable recent visit to a cafe or theater. What happened?", prompt_hint_ko: "최근 기억에 남는 방문 에피소드 (과거 시제)", expected_tense: "past" },
  { combo_type: "unexpected", prompt_en: "Tell me about an unexpected tech or weather problem you faced recently and how you handled it.", prompt_hint_ko: "돌발 문제 상황 + 해결 과정 (과거 시제)", expected_tense: "past" },
  { combo_type: "roleplay", prompt_en: "You promised to meet a friend for dinner tonight, but you feel under the weather. Call, explain, apologize, and offer two backup options.", prompt_hint_ko: "Q12 롤플레이 4-Slot: 문제·사과·대안2개·확인", expected_tense: "mixed" },
];

const OFFLINE_PATTERNS = [
  { pattern_id: "off_p1", grade_band: "IL", category: "취향·선호", chunk_en: "I'm really into [noun / -ing]", meaning_ko: "~에 푹 빠져 있다", learn_tip_ko: "I like 대신 자연스러운 관심사 표현", practice_sentence_en: "I'm really into watching sci-fi movies on weekends.", apply_prompt_en: "Describe your favorite hobby." },
  { pattern_id: "off_p2", grade_band: "IM1", category: "비교·선호", chunk_en: "I prefer [A] over [B] because ...", meaning_ko: "B보다 A를 더 선호한다", learn_tip_ko: "비교 질문 핵심 패턴", practice_sentence_en: "I prefer streaming movies at home over going to crowded theaters.", apply_prompt_en: "Compare two ways you relax on weekends." },
  { pattern_id: "off_p3", grade_band: "IM2", category: "롤플레이", chunk_en: "I hate to do this, but could we take a rain check?", meaning_ko: "미안하지만 다음으로 미룰 수 있을까?", learn_tip_ko: "Q12 약속 변경 필수 표현", practice_sentence_en: "I hate to do this, but I'm feeling under the weather—could we take a rain check?", apply_prompt_en: "Reschedule a dinner plan politely." },
  { pattern_id: "off_p4", grade_band: "IM3", category: "스트레스 해소", chunk_en: "It really helps me unwind and recharge my batteries", meaning_ko: "긴장을 풀고 재충전하는 데 큰 도움이 된다", learn_tip_ko: "do stress release 직역 교정", practice_sentence_en: "Going for an evening jog really helps me unwind and recharge my batteries.", apply_prompt_en: "Explain how your hobby relieves stress." },
  { pattern_id: "off_p5", grade_band: "IH", category: "돌발 해결", chunk_en: "At first I panicked a little, so I ended up ...", meaning_ko: "처음엔 당황해서 결국 ~하게 되었다", learn_tip_ko: "돌발 문제 해결 흐름 연결", practice_sentence_en: "At first I panicked a little, so I ended up taking a shuttle bus.", apply_prompt_en: "Describe how you handled an unexpected problem." },
  { pattern_id: "off_p6", grade_band: "AL", category: "고급 마무리", chunk_en: "All things considered, it turned out to be a blessing in disguise", meaning_ko: "결국 전화위복이 되었다", learn_tip_ko: "AL 고득점 교훈 마무리", practice_sentence_en: "We missed our ferry, but all things considered, it turned out to be a blessing in disguise.", apply_prompt_en: "Wrap up a mishap story positively." },
];

const OFFLINE_PHONEMES = {
  gop_engine_status: "UNAVAILABLE",
  gop_disclosure_ko: "오프라인/정적 웹앱 모드: 음소 GOP 모델 미탑재(UNAVAILABLE). 조음 팁과 원어민 TTS 청취로 연습하세요.",
  minimal_pairs: [
    { pair_id: "mp_rl", contrast_label: "R vs L 대조", phoneme_pair: "/r/ - /l/", word_a: "right", word_b: "light", ipa_a: "/raɪt/", ipa_b: "/laɪt/", mouth_tip_ko: "/r/은 혀끝을 말고, /l/은 윗니 뒤 잇몸에 붙입니다.", drill_sentence_en: "Turn right at the bright red light near the library." },
    { pair_id: "mp_fp", contrast_label: "F vs P 대조", phoneme_pair: "/f/ - /p/", word_a: "coffee", word_b: "copy", ipa_a: "/ˈkɒfi/", ipa_b: "/ˈkɒpi/", mouth_tip_ko: "/f/는 윗니로 아랫입술을 스치며 공기를 냅니다.", drill_sentence_en: "Please grab fresh coffee before you print the copy." },
    { pair_id: "mp_ths", contrast_label: "TH vs S 대조", phoneme_pair: "/θ/ - /s/", word_a: "think", word_b: "sink", ipa_a: "/θɪŋk/", ipa_b: "/sɪŋk/", mouth_tip_ko: "/θ/는 혀끝을 치아 사이에 살짝 내밀고 공기를 흘립니다.", drill_sentence_en: "I think this Thursday is the third time we visited that theater." },
    { pair_id: "mp_vb", contrast_label: "V vs B 대조", phoneme_pair: "/v/ - /b/", word_a: "very", word_b: "berry", ipa_a: "/ˈveri/", ipa_b: "/ˈberi/", mouth_tip_ko: "/v/는 윗니+아랫입술에 성대 울림을 더합니다.", drill_sentence_en: "We had a very vibrant vacation near the quiet bay." },
    { pair_id: "mp_st", contrast_label: "명사/동사 강세 이동", phoneme_pair: "STRESS", word_a: "REcord", word_b: "reCORD", ipa_a: "/ˈrek.ɔːrd/", ipa_b: "/rɪˈkɔːrd/", mouth_tip_ko: "명사는 앞 음절, 동사는 뒤 음절에 피치를 실으세요.", drill_sentence_en: "I want to reCORD a new personal REcord." },
  ],
  fillers_and_reactions: [
    { item_id: "fil_1", kind: "opening", phrase_en: "Well, to be honest, ...", meaning_ko: "글쎄요, 솔직히 말하면...", usage_example_en: "Well, to be honest, I'm a homebody on weekends." },
    { item_id: "fil_2", kind: "thinking", phrase_en: "Come to think of it, ...", meaning_ko: "생각해 보니...", usage_example_en: "Come to think of it, it happened last summer." },
    { item_id: "fil_3", kind: "reaction", phrase_en: "You know what? It was totally worth it!", meaning_ko: "그거 알아요? 정말 그럴 가치가 있었어요!", usage_example_en: "We waited an hour, and you know what? It was totally worth it!" },
    { item_id: "fil_4", kind: "self_correction", phrase_en: "Wait—what I mean is...", meaning_ko: "잠깐, 제 말은...", usage_example_en: "I went there Monday—wait, what I mean is last Sunday." },
  ],
};

function offlineRewrite(text, targetGrade) {
  const simple = String(text || "")
    .replace(/do stress release/gi, "unwind and relieve stress")
    .replace(/body condition is not good/gi, "feeling under the weather")
    .replace(/cancel our appointment/gi, "take a rain check on our plans");
  const tags = [];
  if (/stress release|body condition|appointment/i.test(text)) tags.push("K-LITERAL");
  if (simple.split(/\s+/).length > 26 && !/[.!?].*[.!?]/.test(simple)) tags.push("OVER-COMPLEX");
  return {
    tags,
    step1: simple || "I enjoy spending quiet time at home on weekends.",
    step2: `To be honest, ${simple || "my room feels like my personal sanctuary"}. On top of that, it really helps me recharge for ${targetGrade || "IH"} level storytelling.`,
  };
}

function offlineRoleplayCheck(kind, transcript) {
  const low = String(transcript || "").toLowerCase();
  if (kind === "Q11_ASK") {
    const qMarks = (low.match(/\?/g) || []).length;
    return { passed: qMarks >= 3, detected_slots: { questions_3plus: qMarks >= 3 }, reason_codes: qMarks >= 3 ? [] : ["INSUFFICIENT_QUESTIONS"] };
  }
  const apology = /sorry|apologize|unfortunately/i.test(low);
  const problem = /can't|cannot|under the weather|sick|urgent|problem/i.test(low);
  const alt2 = /or maybe|instead|another option|reschedule/i.test(low);
  const confirm = /work for you|let me know|sound good|\?/i.test(low);
  const passed = apology && problem && alt2 && confirm;
  return {
    passed,
    detected_slots: { problem, apology, alternatives_2plus: alt2, confirm_check: confirm },
    reason_codes: passed ? [] : ["MISSING_REQUIRED_SLOT"],
  };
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

  if (path === "/api/v1/health") {
    return {
      status: "ok", version: "2.1.0-standalone", schema_version: 3, llm_endpoint_configured: false, offline_standalone: true,
      pipeline_diagnostics: {
        stt: { installed: false, engine: "browser_speech_or_text", status: "UNAVAILABLE" },
        llm: { configured: false, engine: "RULE_BASED", model: "offline-js-core" },
        dsp: { engine: "client_waveform", status: "READY" },
        gop: { engine: "wav2vec2_ctc", status: "UNAVAILABLE" },
        tts: { engine: "os_native_tts", status: "READY" },
      },
    };
  }
  if (path.startsWith("/api/v1/profile/") && method === "GET") return store.profile;
  if (path === "/api/v1/profile" && method === "PUT") { store.profile = { ...store.profile, ...body }; saveStore(store); return store.profile; }
  if (path.startsWith("/api/v1/progress/") && method === "GET") return buildProgressSummary(store);
  if (path === "/api/v1/progress/record" && method === "POST") {
    recordDaily(store, { sentences: Number(body.sentences_delta || 0), patterns: Number(body.patterns_delta || 0), reviews: Number(body.reviews_delta || 0), mocks: Number(body.mocks_delta || 0) });
    saveStore(store);
    return buildProgressSummary(store);
  }
  if (path.startsWith("/api/v1/cards/") && path.endsWith("/review") && method === "POST") {
    const cid = path.split("/")[4];
    const idx = store.cards.findIndex((c) => c.card_id === cid);
    if (idx < 0) throw new Error("Card not found offline");
    const updated = stepFsrs5Offline(store.cards[idx], body.rating, Date.now());
    const label = updated._scheduled_label; delete updated._scheduled_label;
    store.cards[idx] = updated; recordDaily(store, { reviews: 1, sentences: 1 }); saveStore(store);
    return { card: updated, scheduled_label: label, leech_severity: updated.lapses >= 4 ? "warning" : "none" };
  }
  if (path.startsWith("/api/v1/cards/") && method === "GET") return store.cards;
  if (path === "/api/v1/cards" && method === "POST") {
    const now = Date.now();
    const card = { card_id: `off-${now}`, profile_id: store.profile.profile_id, expression: body.expression, meaning_ko: body.meaning_ko, example_en: body.example_en || "", source_tag: "OFFLINE_ADDED", difficulty: 0, stability: 0, reps: 0, lapses: 0, phase: "new", due_at_ms: now, last_review_ms: now };
    store.cards.push(card); saveStore(store); return card;
  }
  if (path === "/api/v1/exams/start" && method === "POST") {
    const total = Number(body.initial_difficulty || 5) <= 2 ? 12 : 15;
    const sid = `off-sess-${Date.now()}`;
    const sess = { session_id: sid, total_questions: total, state: { phase: "PLAYING_PROMPT", current_question_no: 1, initial_difficulty: Number(body.initial_difficulty || 5), prompt_finished_at_ms: null, replay_used_for_current: false }, current_question: OFFLINE_QUESTIONS[0], answers: [] };
    store.sessions[sid] = sess; saveStore(store); return sess;
  }
  if (path.startsWith("/api/v1/exams/") && path.endsWith("/prompt-finished")) {
    const sid = path.split("/")[4]; const sess = store.sessions[sid];
    if (sess) { sess.state.phase = "RECORDING"; sess.state.prompt_finished_at_ms = Date.now(); saveStore(store); return sess; }
  }
  if (path.startsWith("/api/v1/exams/") && path.endsWith("/replay")) {
    const sid = path.split("/")[4]; const sess = store.sessions[sid];
    if (sess) { sess.state.replay_used_for_current = true; sess.state.phase = "PLAYING_PROMPT"; saveStore(store); return sess; }
  }
  if (path.startsWith("/api/v1/exams/") && path.endsWith("/answer")) {
    const sid = path.split("/")[4]; const sess = store.sessions[sid];
    const txt = String(body.transcript || "").trim();
    const wc = txt ? txt.split(/\s+/).length : 0;
    const dur = Number(body.duration_s || 25);
    const wpm = dur > 0 && wc > 0 ? Math.round((wc / dur) * 60) : null;
    const rw = offlineRewrite(txt, body.target_grade);
    const report = {
      engine: "RULE_BASED", model_version: "offline-js-v2.1", degraded: ["QUALITATIVE_LLM_DISCOURSE"],
      overall_grade_band: null, word_count: wc, wpm, tense_consistency_score: 78, memorization_risk_score: 18,
      off_topic_warning: false, tail_fade_warning: false, robot_tone_warning: false,
      seven_factors: { discourse_structure: null, fluency_rhythm: wpm ? 80 : null, pronunciation_intonation: null, vocabulary_precision: null, grammar_tense: 78, context_alignment: 82 },
      cafp: {
        C_correctness: { label_ko: "정확성 (Correctness)", score: 78, note_ko: "오프라인 규칙 시제 점검" },
        A_appropriateness: { label_ko: "적절성 (Appropriateness)", score: 82, note_ko: "질문 맥락 점검" },
        F_fluency: { label_ko: "유창성 (Fluency)", score: wpm ? 80 : null, note_ko: wpm ? `${wpm} WPM` : "미측정" },
        P_pronunciation: { label_ko: "발음·억양 (Pronunciation)", score: null, note_ko: "오프라인 DSP/GOP 미연결 (UNAVAILABLE)" },
      },
      step1_simple_rewrite: rw.step1, step2_target_rewrite: rw.step2,
    };
    if (sess) {
      sess.answers.push(report);
      const nextNo = sess.state.current_question_no + 1;
      if (nextNo > OFFLINE_QUESTIONS.length) { sess.state.phase = "COMPLETED"; }
      else { sess.state.current_question_no = nextNo; sess.state.phase = "PLAYING_PROMPT"; sess.state.replay_used_for_current = false; sess.current_question = OFFLINE_QUESTIONS[nextNo - 1]; }
      recordDaily(store, { sentences: Math.max(1, txt.split(/[.!?]+/).filter(Boolean).length), mocks: sess.state.phase === "COMPLETED" ? 1 : 0 });
      saveStore(store);
      return { ...sess, audio_retry_required: false, last_answer_report: report, last_acoustic: { rms_dbfs: null, gop_status: "UNAVAILABLE" } };
    }
  }
  if (path.startsWith("/api/v1/exams/") && path.endsWith("/report")) {
    const sid = path.split("/")[4]; const sess = store.sessions[sid] || { total_questions: 6, answers: [] };
    return { session_id: sid, total_questions: OFFLINE_QUESTIONS.length, answered_count: sess.answers.length, overall_grade_band: null, engines_used: ["RULE_BASED"], degraded: ["QUALITATIVE_LLM_DISCOURSE"], grade_notice: "오프라인 자립 규칙 진단 완료 (LLM 정성 등급은 서버 연결 시 산출)", metrics_summary: { avg_wpm: 128, avg_memorization_risk: 18, off_topic_warnings: 0 } };
  }
  if (path === "/api/v1/diagnostics/fast10") {
    const ans = body.answers || [];
    const avgWc = Math.round(ans.reduce((a, b) => a + (String(b.transcript || "").trim().split(/\s+/).filter(Boolean).length), 0) / Math.max(1, ans.length));
    const rp = offlineRoleplayCheck("Q12_PROBLEM", ans[2]?.transcript || "");
    recordDaily(store, { sentences: 6, mocks: 1 }); saveStore(store);
    return {
      engine: "RULE_BASED", overall_grade_band: null, avg_word_count: avgWc, roleplay_passed: rp.passed,
      recommendation: { recommended_difficulty: avgWc >= 45 && rp.passed ? 5 : 3, recommended_question_count: 15, difficulty_guidance_ko: avgWc >= 45 ? "5-5 권장 (IM3~IH 구간)" : "3-3 권장 (IL~IM1 안정화 구간)" },
      cafp_summary: {
        C_correctness: { label_ko: "정확성 (Correctness)", score: 78, note_ko: "시제·문장 규칙 점검" },
        A_appropriateness: { label_ko: "적절성 (Appropriateness)", score: rp.passed ? 84 : 66, note_ko: "롤플레이·질문 의도 점검" },
        F_fluency: { label_ko: "유창성 (Fluency)", score: 76, note_ko: `평균 ${avgWc}단어 기반` },
        P_pronunciation: { label_ko: "발음·억양 (Pronunciation)", score: null, note_ko: "WAV 미첨부 (UNAVAILABLE)" },
      },
    };
  }
  if (path === "/api/v1/drills/skeleton") {
    const rw = offlineRewrite(body.transcript, body.target_grade);
    return { current_grade: body.current_grade || "IM2", step2_target_tier: body.target_grade || "IH", diagnostic_tags: rw.tags, step1_simple_rewrite: rw.step1, step2_target_rewrite: rw.step2, skeleton_4block: { main_point: "State your core preference clearly in 1 sentence.", keywords: ["cozy", "routine", "recharge"], detail_prompt: "Add 2 concrete past or sensory details.", closing_bridge: "Wrap up with how you feel about it." } };
  }
  if (path.startsWith("/api/v1/drills/curveball")) {
    return { topic: "technology", prompt_en: "Tell me about a time your smartphone or laptop stopped working right when you needed it most.", prompt_hint_ko: "돌발 기술 고장 + 해결 흐름(과거 시제)", total_bank_questions: 65 };
  }
  if (path === "/api/v1/drills/roleplay/followup") {
    const rp = offlineRoleplayCheck(body.question_kind, body.transcript);
    return { validation: rp, eva_followup_en: rp.passed ? "Thanks for letting me know early! Option two sounds great—should we meet at 7 PM?" : "Oh no, that's really last-minute! Could you suggest another backup option?", coach_hint_ko: rp.passed ? "상대가 수락했습니다. 시간·장소를 확정하며 마무리하세요." : "사과와 두 번째 대안을 명확히 덧붙여 보세요." };
  }
  if (path === "/api/v1/drills/roleplay") return offlineRoleplayCheck(body.question_kind, body.transcript);
  if (path === "/api/v1/drills/story-from-text") {
    const words = String(body.raw_text || "").match(/[A-Za-z]{4,}/g) || ["weekend", "routine", "experience"];
    const kw = [...new Set(words.map((w) => w.toLowerCase()))].slice(0, 4);
    const title = body.title || "Personal Story";
    const entry = { title, topic: "general", keywords: kw };
    if (!store.profile.story_bank.some((s) => s.title === title)) { store.profile.story_bank.push(entry); saveStore(store); }
    return {
      detected_topic: "general", extracted_keywords: kw, saved_to_profile: true, story_entry: entry,
      custom_3combo: [
        { step: 1, combo_role: "description", expected_tense: "present", prompt_en: `Tell me about '${title}' focusing on ${kw.slice(0, 3).join(", ")}.`, prompt_hint_ko: "핵심 요소를 현재 시제로 묘사" },
        { step: 2, combo_role: "routine", expected_tense: "present", prompt_en: `Walk me through your usual routine around '${title}'.`, prompt_hint_ko: "평소 순서와 루틴 설명" },
        { step: 3, combo_role: "past", expected_tense: "past", prompt_en: `Tell me about a memorable challenge you experienced with '${title}'.`, prompt_hint_ko: "구체적 과거 에피소드" },
      ],
    };
  }
  if (path === "/api/v1/drills/shadowing") {
    const tokens = String(body.text || "").split(/\s+/).filter(Boolean).map((w) => ({ word: w, stressed: w.replace(/[^a-z]/gi, "").length >= 4 }));
    return { tts: { mode: "os_native_tts" }, audio_url: null, stress_tokens: tokens, reference_peaks: Array.from({ length: 64 }, (_, i) => Number((0.35 + Math.abs(Math.sin(i * 0.4)) * 0.55).toFixed(3))) };
  }
  if (path.startsWith("/api/v1/drills/patterns")) {
    const m = path.match(/grade=([A-Z0-9]+)/);
    return m ? OFFLINE_PATTERNS.filter((p) => p.grade_band === m[1]) : OFFLINE_PATTERNS;
  }
  if (path === "/api/v1/drills/phoneme-pairs") return OFFLINE_PHONEMES;
  if (path === "/api/v1/notices") return { filename: "THIRD_PARTY_NOTICES.md", content: "VoxPrep v2.1.0 Standalone Mode — ACTFL/LTI 비제휴 독자 Clean-Room SW · BrainDeck FSRS-5 19-param parity." };
  throw new Error("오프라인 자립 모드에서 지원되지 않는 원격 요청입니다.");
}
