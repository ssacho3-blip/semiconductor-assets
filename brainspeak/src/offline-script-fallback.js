/**
 * Offline Standalone Fallback for BrainSpeak v3.2 AI Spoken Script Studio.
 * Keeps `offline-core.js` under the 450-LOC static gate while providing full offline parity.
 */

export const OFFLINE_SCRIPT_TOPICS = [
  { id: "home", label_ko: "집 / 거주 공간", keywords: ["cozy apartment", "study room", "warm lighting", "weekend chores", "personal sanctuary"] },
  { id: "cafe", label_ko: "카페 / 커피숍", keywords: ["neighborhood roastery", "iced Americano", "wooden desk", "quiet jazz", "recharge my batteries"] },
  { id: "movies", label_ko: "영화 감상", keywords: ["sci-fi thriller", "IMAX theater", "weekend streaming", "great soundtrack", "plot twist"] },
  { id: "music", label_ko: "음악 감상", keywords: ["acoustic playlist", "noise-canceling headphones", "morning commute", "lift my mood", "live acoustic"] },
  { id: "travel", label_ko: "국내/해외 여행", keywords: ["coastal town", "local street food", "unexpected rain", "scenic trail", "unforgettable view"] },
  { id: "parks", label_ko: "공원 산책", keywords: ["riverside park", "evening breeze", "walking path", "clear my head", "sunset sky"] },
  { id: "shopping", label_ko: "쇼핑", keywords: ["online reviews", "weekend outlet", "great bang for the buck", "minimalist style", "impulsive buy"] },
  { id: "jogging", label_ko: "조깅 / 운동", keywords: ["Han River trail", "running shoes", "30-minute jog", "stay in shape", "sweat out stress"] },
  { id: "concerts", label_ko: "콘서트 / 공연", keywords: ["live band", "electric atmosphere", "sing along", "front row", "goosebumps"] },
  { id: "staycation", label_ko: "집에서 휴가 (스테이케이션)", keywords: ["sleep in", "delivery food", "binge-watch", "zero alarm", "total reset"] },
  { id: "cooking", label_ko: "요리", keywords: ["simple pasta", "fresh ingredients", "Sunday brunch", "YouTube recipe", "comfort food"] },
  { id: "family", label_ko: "가족", keywords: ["Sunday dinner", "catch up", "laugh together", "parents' house", "warm memory"] },
];

export const OFFLINE_SCRIPT_ROLES = [
  { id: "description", label_ko: "묘사 (장소·최애 설명)" },
  { id: "routine", label_ko: "루틴 (평소 습관·빈도)" },
  { id: "past", label_ko: "과거 경험 (기억에 남는 돌발)" },
  { id: "compare", label_ko: "과거 vs 현재 비교" },
  { id: "roleplay", label_ko: "롤플레이 (질문·대안 제시)" },
];

export const OFFLINE_GRADE_SPECS = {
  IL: { label_ko: "IL (초급 하 · 짧고 명확한 단문 4~5문장)", word_range: [50, 75], sentence_count: "4-5 short sentences" },
  IM1: { label_ko: "IM1 (중급 하 · 이유·구체 정보 5~6문장)", word_range: [70, 95], sentence_count: "5-6 clear sentences" },
  IM2: { label_ko: "IM2 (중급 중 · 현재/과거 시제 구분 6~8문장)", word_range: [90, 120], sentence_count: "6-8 connected sentences" },
  IM3: { label_ko: "IM3 (중급 상 · 문단 흐름 + 자연 구어 표현)", word_range: [105, 135], sentence_count: "7-9 flowing sentences" },
  IH: { label_ko: "IH (중상급 · 문단형 스토리텔링 + 필러·구동사)", word_range: [125, 160], sentence_count: "8-10 paragraph sentences" },
  AL: { label_ko: "AL (최상급 · 원어민 즉흥 구어·관용·성찰 마무리)", word_range: [145, 185], sentence_count: "9-12 nuanced sentences" },
};

function normKeywords(raw, topicObj) {
  const list = [];
  const seen = new Set();
  for (const item of Array.isArray(raw) ? raw : [raw]) {
    for (const part of String(item || "").split(/[,;\n]+/)) {
      const tok = part.replace(/\s+/g, " ").trim().slice(0, 48);
      if (tok && !seen.has(tok.toLowerCase())) {
        seen.add(tok.toLowerCase());
        list.push(tok);
      }
      if (list.length >= 6) break;
    }
    if (list.length >= 6) break;
  }
  return list.length ? list : topicObj.keywords.slice(0, 4);
}

function buildOfflineScript(body, store, saveStore) {
  const topicId = String(body.topic || "home").trim().toLowerCase();
  const topicObj = OFFLINE_SCRIPT_TOPICS.find((t) => t.id === topicId) || OFFLINE_SCRIPT_TOPICS[0];
  const role = OFFLINE_SCRIPT_ROLES.some((r) => r.id === body.question_role) ? body.question_role : "description";
  const grade = OFFLINE_GRADE_SPECS[body.target_grade] ? body.target_grade : (store.profile?.target_grade || "IH");
  const kws = normKeywords(body.keywords, topicObj);
  const [k1, k2 = k1, k3 = k2, k4 = k3] = kws;
  const high = grade === "IH" || grade === "AL";
  const note = String(body.custom_note || "").trim().slice(0, 140);

  let mp = `My favorite thing about ${topicObj.id} is ${k1}, especially because of ${k2}.`;
  let beats = [];
  if (role === "past") {
    mp = `I still remember an unexpected moment involving ${k1} recently.`;
    beats = high
      ? [
          `Well, to be honest, / one past episode around ${k1} immediately comes to mind.`,
          `A few weeks ago, / I was really looking forward to enjoying ${k2}.`,
          `Everything started smoothly, / until an unexpected hiccup popped up with ${k3}.`,
          `So I took a deep breath, improvised on the spot, / and leaned into ${k4} instead.`,
          "Looking back, it turned out to be such a memorable experience.",
        ]
      : [
          `Last month, something memorable happened with ${k1}.`,
          `At first, I wanted to enjoy ${k2} calmly.`,
          `Suddenly, a small issue came up with ${k3}, so I switched to ${k4}.`,
          "In the end, everything worked out really well.",
        ];
  } else if (role === "routine") {
    mp = `My regular ${topicObj.id} routine usually centers around ${k1} and ${k2}.`;
    beats = [
      `${high ? "Well, to be honest," : "Usually,"} my ${topicObj.id} routine starts with ${k1}.`,
      `Once I'm settled in, / I naturally combine ${k2} with ${k3}.`,
      `Even during a busy week, / making time for ${k4} keeps my mood steady.`,
      high ? "All things considered, it really helps me recharge my batteries." : "That's why it's a great part of my week.",
    ];
  } else if (role === "compare") {
    mp = `My habit around ${topicObj.id} has changed a lot from before, especially around ${k1}.`;
    beats = [
      `Honestly, my perspective on ${topicObj.id} has shifted quite a bit over the years.`,
      `In the past, I used to care mostly about ${k1}.`,
      `Nowadays, though, / I appreciate ${k2} and ${k3} much more.`,
      `With my busier schedule, / ${k4} feels way more meaningful to me now.`,
    ];
  } else if (role === "roleplay") {
    mp = `I'm calling about ${k1}, and I'd like to resolve the issue with two options.`;
    beats = [
      `Hi there! I'm calling about ${k1} because a small issue just came up.`,
      `I'm really sorry for the short notice regarding ${k2}.`,
      `First, could we switch to ${k3} instead?`,
      `Or as a second option, / would ${k4} work better on your end?`,
      "Please let me know which option works best for you—thanks so much!",
    ];
  } else {
    beats = high
      ? [
          `Well, to be honest, / when it comes to ${topicObj.id}, ${k1} is hands down my favorite.`,
          `What really draws me in is ${k2}—/ it gives the whole place such a warm, inviting vibe.`,
          `You know, having ${k3} right there / makes it feel like my own personal sanctuary.`,
          `Whenever I've had a draining week, / leaning into ${k4} really hits the spot.`,
          "All things considered, it really helps me recharge my batteries.",
        ]
      : [
          `Honestly, if I had to describe my favorite ${topicObj.id} experience, / I'd talk about ${k1}.`,
          `The first thing you notice is ${k2}, which feels super welcoming.`,
          `On top of that, I really enjoy ${k3} and ${k4} whenever I need a break.`,
          "That's why I love spending time there.",
        ];
  }
  if (note) beats.splice(beats.length - 1, 0, `In particular, ${note.replace(/\.$/, "")}.`);

  const scriptEn = beats.map((b) => b.replace(/\s*\/\s*/g, " ")).join(" ");
  let saved = false;
  if (body.save_to_profile && store?.profile) {
    const entry = {
      title: `[${grade}] ${topicObj.label_ko} (${role})`,
      topic: topicObj.id,
      role,
      target_grade: grade,
      keywords: kws,
      main_point_en: mp,
      natural_script_en: scriptEn,
      updated_at_ms: Date.now(),
    };
    store.profile.story_bank = [...(store.profile.story_bank || []).filter((s) => s.title !== entry.title), entry].slice(-50);
    saveStore(store);
    saved = true;
  }

  return {
    topic: topicObj.id,
    topic_label_ko: topicObj.label_ko,
    question_role: role,
    target_grade: grade,
    target_word_range: OFFLINE_GRADE_SPECS[grade].word_range,
    keywords: kws,
    main_point_en: mp,
    natural_script_en: scriptEn,
    spoken_beats: beats,
    keyword_anchors: kws.slice(0, 5).map((kw, i) => ({
      keyword: kw,
      chunk_en: `weave '${kw}' naturally into your sentence`,
      cue_ko: `키워드 ${i + 1}: '${kw}'에 강세를 실어 자연스럽게 발화`,
    })),
    closing_line_en: beats[beats.length - 1].replace(/\s*\/\s*/g, " "),
    delivery_tip_ko: `${grade} 목표: 통암기 대신 '/' 호흡 지점에서 0.4초 쉬고 키워드(${kws.slice(0, 3).join(", ")}) 중심으로 자연스럽게 말해보세요.`,
    key_expressions: [
      { expression: k1, meaning_ko: `${topicObj.label_ko} 개인 핵심 키워드`, example_en: beats[0].replace(/\s*\/\s*/g, " ") },
      { expression: high ? "recharge my batteries" : "take a break", meaning_ko: "재충전하다 / 휴식하다", example_en: "Spending quiet time there really helps me recharge my batteries." },
      { expression: high ? "all things considered" : "that's why", meaning_ko: "모든 걸 고려했을 때 / 그래서", example_en: "All things considered, it's my favorite way to unwind." },
    ],
    word_count: scriptEn.split(/\s+/).filter(Boolean).length,
    source: "rule",
    engine: "RULE_BASED",
    model: "offline-js-script-v3.2",
    degraded: ["LLM_SCRIPT_OFFLINE_FALLBACK"],
    audio_url: null,
    tts_mode: "web_speech_fallback",
    saved_to_profile: saved,
  };
}

export function handleOfflineScriptRequest(path, body, store, saveStore) {
  if (path.startsWith("/api/v1/scripts/presets")) {
    const surveys = store?.profile?.selected_surveys || ["home", "cafe", "movies", "music", "travel"];
    return {
      profile_id: store?.profile?.profile_id || "owner_dogfooding",
      selected_surveys: surveys,
      target_grade: store?.profile?.target_grade || "IH",
      topics: OFFLINE_SCRIPT_TOPICS.map((t) => ({ ...t, in_survey: surveys.includes(t.id) })),
      roles: OFFLINE_SCRIPT_ROLES,
      grade_specs: OFFLINE_GRADE_SPECS,
    };
  }
  if (path === "/api/v1/scripts/generate") {
    return buildOfflineScript(body, store, saveStore);
  }
  if (path === "/api/v1/scripts/save") {
    const topicId = String(body.topic || "home").trim().toLowerCase();
    const topicObj = OFFLINE_SCRIPT_TOPICS.find((t) => t.id === topicId) || OFFLINE_SCRIPT_TOPICS[0];
    const role = OFFLINE_SCRIPT_ROLES.some((r) => r.id === body.question_role) ? body.question_role : "description";
    const grade = OFFLINE_GRADE_SPECS[body.target_grade] ? body.target_grade : (store.profile?.target_grade || "IH");
    const entry = {
      title: `[${grade}] ${topicObj.label_ko} (${role})`,
      topic: topicObj.id,
      role,
      target_grade: grade,
      keywords: normKeywords(body.keywords, topicObj),
      main_point_en: String(body.main_point_en || "").slice(0, 600),
      natural_script_en: String(body.natural_script_en || "").slice(0, 4000),
      updated_at_ms: Date.now(),
    };
    if (store?.profile) {
      store.profile.story_bank = [...(store.profile.story_bank || []).filter((s) => s.title !== entry.title), entry].slice(-50);
      saveStore(store);
    }
    return { saved_to_profile: true, title: entry.title, story_count: (store?.profile?.story_bank || []).length };
  }
  throw new Error("Unsupported offline script request");
}

export async function tryStandaloneDirectAiScript(payload, cfg, fallbackResult) {
  if (!cfg.ai_base_url || !cfg.ai_cloud_consent || !cfg.ai_base_url.startsWith("https://")) return fallbackResult;
  const endpoint = `${cfg.ai_base_url.replace(/\/+$/, "").replace(/\/v1$/, "")}/v1/chat/completions`;
  const prompt = [
    "You are an American OPIc speaking coach. Return ONLY valid JSON with keys:",
    "main_point_en, natural_script_en, spoken_beats (array of breath-group strings with ' / '),",
    "keyword_anchors (array of {keyword, chunk_en, cue_ko}), closing_line_en, delivery_tip_ko,",
    "key_expressions (array of 3 {expression, meaning_ko, example_en}).",
    `Topic: ${payload.topic}, Role: ${payload.question_role}, Target Grade: ${payload.target_grade}`,
    `Keywords: ${JSON.stringify(payload.keywords)}`,
    `Note: ${payload.custom_note || "None"}`,
  ].join("\n");
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cfg.ai_api_key ? { Authorization: `Bearer ${cfg.ai_api_key}` } : {}),
      },
      body: JSON.stringify({
        model: cfg.ai_model || "gpt-4o-mini",
        temperature: 0.45,
        max_tokens: 1200,
        messages: [{ role: "user", content: prompt }],
      }),
    });
    if (!res.ok) return fallbackResult;
    const data = await res.json();
    const raw = String(data?.choices?.[0]?.message?.content || "").replace(/```(?:json)?|```/gi, "").trim();
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start < 0 || end <= start) return fallbackResult;
    const parsed = JSON.parse(raw.slice(start, end + 1));
    const scriptEn = String(parsed?.natural_script_en || "").trim();
    const mpEn = String(parsed?.main_point_en || "").trim();
    if (!scriptEn || scriptEn.split(/\s+/).length < 25 || !mpEn) return fallbackResult;
    const beats = Array.isArray(parsed.spoken_beats)
      ? parsed.spoken_beats.map((b) => String(b || "").trim()).filter(Boolean).slice(0, 14)
      : [];
    const anchors = Array.isArray(parsed.keyword_anchors)
      ? parsed.keyword_anchors
          .filter((a) => a && typeof a === "object" && a.keyword && a.chunk_en)
          .slice(0, 6)
          .map((a) => ({ keyword: String(a.keyword).trim(), chunk_en: String(a.chunk_en).trim(), cue_ko: String(a.cue_ko || "").trim() }))
      : [];
    const exprs = Array.isArray(parsed.key_expressions)
      ? parsed.key_expressions
          .filter((e) => e && typeof e === "object" && e.expression && e.meaning_ko)
          .slice(0, 4)
          .map((e) => ({ expression: String(e.expression).trim(), meaning_ko: String(e.meaning_ko).trim(), example_en: String(e.example_en || mpEn).trim() }))
      : [];
    return {
      ...fallbackResult,
      main_point_en: mpEn,
      natural_script_en: scriptEn,
      spoken_beats: beats.length >= 3 ? beats : fallbackResult.spoken_beats,
      keyword_anchors: anchors.length ? anchors : fallbackResult.keyword_anchors,
      closing_line_en: String(parsed.closing_line_en || "").trim() || fallbackResult.closing_line_en,
      delivery_tip_ko: String(parsed.delivery_tip_ko || "").trim() || fallbackResult.delivery_tip_ko,
      key_expressions: exprs.length ? exprs : fallbackResult.key_expressions,
      word_count: scriptEn.split(/\s+/).filter(Boolean).length,
      source: "llm",
      engine: "LLM_CLOUD",
      model: cfg.ai_model || "direct-ai-api",
      degraded: [],
    };
  } catch {
    return fallbackResult;
  }
}
