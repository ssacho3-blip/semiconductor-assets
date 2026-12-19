/**
 * V4.5 Rich Offline Script Builder (50 Clean-Room Stories + Q11/Q12 Roleplay Split)
 * & Personal FSRS-5 19-Weight Scheduler.
 * ZERO DOM, ZERO I/O — keeps offline-v4-router.js well under the 450-LOC static gate.
 */

import { splitSentenceBeats } from "./script-schedule-viewmodel.js";

const DAY_MS = 86_400_000;
const FSRS_W = [
  0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575,
  0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621,
];

function hasKorean(text) {
  return /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/.test(String(text || ""));
}

export function splitDeliveryBeats(text) {
  return splitSentenceBeats(text, 30);
}
export const splitBeatsMax12 = splitDeliveryBeats;

/** Pure parity normalizer matching Python recompute_delivery_json() Zero-Fabricated-Alignment rules. */
export function normalizeBeatMeaningsKo(rawKo, beats, prevBeats = null, explicitOverride = false, incomingSpokenBeats = null) {
  if (!Array.isArray(beats) || beats.length === 0) return [];
  // P1-1 Fail-Closed: only reject an explicit beat_meanings_ko override when paired with conflicting spoken_beats
  if (explicitOverride && Array.isArray(incomingSpokenBeats) && incomingSpokenBeats.length > 0) {
    if (incomingSpokenBeats.length !== beats.length) return [];
    for (let i = 0; i < beats.length; i += 1) {
      if (String(incomingSpokenBeats[i] || "").trim() !== String(beats[i] || "").trim()) return [];
    }
  }
  if (!explicitOverride && Array.isArray(prevBeats) && prevBeats.length > 0) {
    if (prevBeats.length !== beats.length) return [];
    for (let i = 0; i < beats.length; i += 1) {
      if (String(prevBeats[i] || "").trim() !== String(beats[i] || "").trim()) return [];
    }
  }
  if (!Array.isArray(rawKo) || rawKo.length !== beats.length) return [];
  const cleaned = [];
  for (const item of rawKo) {
    if (typeof item !== "string") return [];
    const trimmed = item.trim().slice(0, 240);
    if (!trimmed) return [];
    cleaned.push(trimmed);
  }
  return cleaned;
}

const GRADE_RANK = { IL: 1, IM1: 2, IM2: 3, IM3: 4, IH: 5, AL: 6 };

function findMatchingStory(pack, topicId, anchor = "", targetGrade = "IH") {
  const stories = Array.isArray(pack?.stories) ? pack.stories : [];
  if (stories.length === 0) return null;
  const tid = String(topicId || "").trim().toLowerCase();
  const maxRank = GRADE_RANK[String(targetGrade || "IH").trim().toUpperCase()] || 5;
  const matches = stories.filter((s) => {
    if (!Array.isArray(s.topics) || !s.topics.includes(tid)) return false;
    const minRank = GRADE_RANK[String(s.min || "IL").trim().toUpperCase()] || 1;
    return minRank <= maxRank;
  });
  if (matches.length === 0) return null;
  // Prefer story whose primary (first) topic matches tid, or whose keywords overlap anchor
  const primary = matches.find((s) => String(s.topics[0] || "").toLowerCase() === tid);
  if (primary) return primary;
  const ancLow = String(anchor || "").toLowerCase();
  if (ancLow) {
    const byAnchor = matches.find((s) => (s.kw || []).some((k) => ancLow.includes(String(k).toLowerCase())));
    if (byAnchor) return byAnchor;
  }
  return matches[0];
}

function formatEnglishNote(customNote) {
  const raw = String(customNote || "").trim();
  if (!raw || hasKorean(raw) || raw.length < 12) return "";
  return /[.!?]$/.test(raw) ? raw : `${raw}.`;
}

function weaveKeywordClause(kws) {
  const k0 = kws[0] || "this experience";
  const k1 = kws[1] || "a calm atmosphere";
  const k2 = kws[2] || "quality personal time";
  const k3 = kws[3] ? ` On top of that, ${kws[3]} adds a special touch that makes the whole moment stand out.` : "";
  const k4 = kws[4] ? ` I also notice how ${kws[4]} brings everything together effortlessly.` : "";
  return { k0, k1, k2, extra: `${k3}${k4}`.trim() };
}

function buildRoleplayScript(comboRole, grade, kw, enNote) {
  const cr = String(comboRole || "").toLowerCase();
  if (cr === "ask_eva") {
    return (
      `You know, since we've been discussing ${kw.k0}, I'd love to ask your perspective too. ` +
      `First, how has ${kw.k1} changed your own daily routine compared to a few years ago? ` +
      `Second, when you weigh the benefits against concerns around ${kw.k2}, where do you personally draw the line? ` +
      `${kw.extra} ${enNote} I'm really curious to hear your take on that!`
    ).replace(/\s+/g, " ").trim();
  }
  const isProblem = cr === "rp_problem";
  if (isProblem) {
    const core =
      `Hi, I'm calling because an unexpected issue just came up regarding ${kw.k0}, and I'm really sorry for the short notice. ` +
      `Unfortunately, ${kw.k1} ran into a snag earlier today, so I won't be able to stick with our original plan. ` +
      `I really hate to put you in a tough spot, so I thought of two practical options to make this right. ` +
      `First, we could reschedule for later this week and switch to ${kw.k2} instead. ` +
      `Or as a second backup option, we could arrange an exchange, replacement, or refund once things settle down. ` +
      `${kw.extra} ${enNote}`.trim();
    if (grade === "IM2" || grade === "IM1" || grade === "IL") {
      return `${core} Which option works better for your schedule?`.replace(/\s+/g, " ").trim();
    }
    const alExt =
      grade === "AL"
        ? " I completely understand how inconvenient last-minute changes can be, so I'm happy to cover any extra adjustment costs on my end."
        : "";
    return `${core}${alExt} Please let me know which alternative works best for you, and I'll confirm everything right away. Thanks so much for understanding.`
      .replace(/\s+/g, " ")
      .trim();
  }
  // Q11 rp_ask (Information inquiry with 3-4 concrete questions)
  const askCore =
    `Hi there, I'm calling to get a few quick details about ${kw.k0} before I finalize my plans. ` +
    `First, could you tell me what options are currently available regarding ${kw.k1}, and whether there are any time restrictions I should know about? ` +
    `Second, how much does everything cost, and do you offer any discounts or packages that include ${kw.k2}? ` +
    `Also, would I need to reserve a spot in advance, or can I just drop by on the weekend? ` +
    `${kw.extra} ${enNote}`.trim();
  const closing =
    grade === "AL"
      ? " If there are any recent policy changes or peak-hour tips I should keep in mind, I'd really appreciate hearing about them too. Thanks a lot for walking me through everything!"
      : " Thank you so much for your help—I'll call back soon once I check my schedule.";
  return `${askCore}${closing}`.replace(/\s+/g, " ").trim();
}

function buildNarrativeByRole(role, grade, kw, enNote, story) {
  const storyBody = story ? String(grade === "IM2" || grade === "IM1" || grade === "IL" ? story.im2 || story.ih : story.ih || story.im2 || "").trim() : "";
  const isLower = grade === "IM2" || grade === "IM1" || grade === "IL";
  const isAL = grade === "AL";

  if (role === "past") {
    const base =
      `Looking back, one memorable experience involving ${kw.k0} still stands out vividly in my mind. ` +
      `At first, everything seemed totally ordinary, and I was just expecting a routine day. ` +
      `Out of nowhere, ${kw.k1} caught me completely off guard and forced me to think on my feet. ` +
      `Instead of panicking, I took a deep breath and focused on ${kw.k2}, which actually turned the situation around. ` +
      `${kw.extra} ${enNote}`.trim();
    const tail = isLower
      ? " Even though it was surprising at first, it ended up being a great memory."
      : isAL
        ? " Looking back on it now, that unexpected twist taught me to stay flexible under pressure. All things considered, what started as a minor headache turned out to be a genuine blessing in disguise, and I still laugh about it whenever it comes up."
        : " In the end, everything worked out much better than I expected, and I still smile whenever I think back on that day. It definitely gave me a story I love sharing with friends.";
    return `${base}${tail}`.replace(/\s+/g, " ").trim();
  }

  if (role === "compare") {
    const base =
      `Compared to a few years ago, the way I experience ${kw.k0} has changed quite noticeably. ` +
      `Back then, things felt much simpler and I rarely paid attention to the smaller details. ` +
      `These days, however, ${kw.k1} plays a huge role in my routine, and I value ${kw.k2} far more than I used to. ` +
      `${kw.extra} ${enNote}`.trim();
    const tail = isLower
      ? " Both eras have their own charm, but I prefer the convenience we have today."
      : isAL
        ? " While I sometimes miss the slower, unhurried pace of the past, the flexibility and variety available today have clearly raised my overall quality of life. Striking a healthy balance between the old and the new is what matters most to me now."
        : " Of course, I still feel a bit nostalgic about how things used to be, yet overall the modern approach saves me time and fits my busy weekday lifestyle much better.";
    return `${base}${tail}`.replace(/\s+/g, " ").trim();
  }

  if (role === "issue") {
    const base =
      `Lately, ${kw.k0} has become a major talking point among both my coworkers and friends. ` +
      `On one hand, ${kw.k1} brings undeniable convenience and helps people handle everyday tasks much more efficiently. ` +
      `On the other hand, relying on it too heavily raises real concerns around ${kw.k2} and long-term sustainability. ` +
      `${kw.extra} ${enNote}`.trim();
    const tail = isLower
      ? " Personally, I think we need sensible rules so everyone can benefit safely."
      : isAL
        ? " From my perspective, resisting change altogether isn't realistic, so the smartest path forward is combining practical guidelines with thoughtful personal habits. When used intentionally rather than passively, it can genuinely enrich daily life without eroding what matters."
        : " Personally, I believe the key isn't choosing one extreme over the other, but setting clear boundaries so we enjoy the upside without losing human connection.";
    return `${base}${tail}`.replace(/\s+/g, " ").trim();
  }

  // description or routine: ground directly on the 50 clean-room stories when topic matches!
  if (storyBody) {
    const kwBridge =
      role === "routine"
        ? `In my own routine, I especially look forward to ${kw.k0}, pair it with ${kw.k1}, and wrap up around ${kw.k2}.`
        : `What stands out most to me personally is ${kw.k0}, because combining ${kw.k1} with ${kw.k2} makes the entire experience genuinely memorable.`;
    const gradeReflection = isLower
      ? ""
      : isAL
        ? " Looking at the bigger picture, carving out this intentional rhythm keeps me grounded during hectic weeks and reminds me not to take simple everyday comforts for granted. Whenever friends ask how I avoid burnout, this is always the first habit I recommend."
        : " All things considered, having this simple ritual gives me a real mental reset after a demanding week, and I always look forward to it.";
    return `${storyBody} ${kwBridge} ${kw.extra} ${enNote}${gradeReflection}`.replace(/\s+/g, " ").trim();
  }

  const descCore =
    role === "routine"
      ? `Whenever I have some free time in my schedule, I follow a pretty consistent routine centered around ${kw.k0}. ` +
        `First, I take a few minutes to unwind and settle into ${kw.k1} so I can leave weekday stress behind. ` +
        `After that, I spend most of my time enjoying ${kw.k2}, which always puts me in a relaxed headspace. ${kw.extra} ${enNote}`.trim()
      : `Honestly, when I think about ${kw.k0}, a few vivid details immediately come to mind. ` +
        `What draws me in most is ${kw.k1}, because it creates a welcoming atmosphere right away. ` +
        `On top of that, ${kw.k2} makes the experience feel genuinely personal rather than ordinary. ${kw.extra} ${enNote}`.trim();
  const descTail = isLower
    ? " Overall, it's one of my favorite ways to relax and recharge."
    : isAL
      ? " All things considered, having this dependable outlet makes a huge difference in how I manage work-life balance, and it's something I always recommend whenever friends ask how I recharge."
      : " All things considered, it's one of my favorite ways to clear my head and recharge my batteries after a demanding week.";
  return `${descCore}${descTail}`.replace(/\s+/g, " ").trim();
}

export function buildOfflineRichScript({
  pack = null,
  topicId = "home",
  questionRole = "description",
  comboRole = "",
  targetGrade = "IH",
  anchor = "",
  keywords = [],
  customNote = "",
  promptEn = "",
}) {
  const grade = String(targetGrade || "IH").trim().toUpperCase();
  const role = String(questionRole || "description").trim().toLowerCase();
  const kws = Array.from(new Set((Array.isArray(keywords) ? keywords : []).map((k) => String(k || "").trim()).filter(Boolean)));
  const kw = weaveKeywordClause(kws);
  const enNote = formatEnglishNote(customNote) || formatEnglishNote(anchor);
  const hasPendingKoNote = hasKorean(customNote) && String(customNote || "").trim().length > 0;
  const story = findMatchingStory(pack, topicId, anchor, grade);

  const scriptEn =
    role === "roleplay" || String(comboRole || "").toLowerCase() === "ask_eva"
      ? buildRoleplayScript(comboRole || role, grade, kw, enNote)
      : buildNarrativeByRole(role, grade, kw, enNote, story);

  const beats = splitDeliveryBeats(scriptEn);
  return {
    topic_id: String(topicId || "home").trim().toLowerCase(),
    question_role: role,
    target_grade: grade,
    personal_anchor_cue: String(anchor || "").trim(),
    keywords: kws,
    main_point_en: story?.mp || beats[0] || "",
    natural_script_en: scriptEn,
    word_count: scriptEn.split(/\s+/).filter(Boolean).length,
    pending_ko_note: hasPendingKoNote ? String(customNote).trim().slice(0, 400) : "",
    needs_ai_polish: hasPendingKoNote,
    delivery: {
      format_version: 3,
      source_prompt_en: String(promptEn || "").trim(),
      spoken_beats: beats,
      key_expressions: [],
      grade_variants: {},
    },
    origin: "manual",
    source: story ? "LOCAL_CORPUS_STORY" : "LOCAL_RICH_TEMPLATE",
  };
}

export function buildOfflineGradeVariants({
  pack = null,
  topicId = "home",
  questionRole = "description",
  comboRole = "",
  targetGrade = "IH",
  keywords = [],
  naturalScriptEn = "",
}) {
  const curGrade = String(targetGrade || "IH").trim().toUpperCase();
  const kws = Array.isArray(keywords) && keywords.length >= 3 ? keywords : ["experience", "routine", "memory"];
  const labels = {
    IM1: "IM1 핵심 3~4문장 (45~70단어)",
    IM2: "IM2 핵심 5문장 (80~100단어)",
    IH: "IH 자연 문단 (120~150단어)",
    AL: "AL 심화 논증·성찰 (145~180단어)",
  };
  const bands = (curGrade === "IM1" || curGrade === "IL") ? ["IM1", "IM2", "IH", "AL"] : ["IM2", "IH", "AL"];
  const out = {};
  for (const g of bands) {
    if (g === curGrade && String(naturalScriptEn || "").trim()) {
      out[g] = { grade: g, script_en: String(naturalScriptEn).trim(), note_ko: "현재 내 대본 (목표 등급)" };
    } else {
      const built = buildOfflineRichScript({ pack, topicId, questionRole, comboRole, targetGrade: g, keywords: kws });
      out[g] = { grade: g, script_en: built.natural_script_en, note_ko: labels[g] };
    }
  }
  return out;
}

export function stepPersonalCardFsrs5(card, rating, nowMs = Date.now()) {
  const r = Math.max(1, Math.min(4, Number(rating || 3)));
  let s = Number(card?.stability || 0);
  let d = Number(card?.difficulty || 0);
  let reps = Number(card?.reps || 0);
  let lapses = Number(card?.lapses || 0);
  if (reps === 0) {
    s = FSRS_W[r - 1];
    d = Math.max(1, Math.min(10, FSRS_W[4] - Math.exp(FSRS_W[5] * (r - 1)) + 1));
  } else {
    const elapsed = Math.max(0, (nowMs - Number(card?.last_review_ms || nowMs)) / DAY_MS);
    const ret = Math.pow(1 + (19 / 81) * (elapsed / Math.max(0.1, s)), -0.5);
    d = Math.max(1, Math.min(10, d - FSRS_W[6] * (r - 3)));
    if (r === 1) {
      lapses += 1;
      s = Math.max(0.1, FSRS_W[11] * Math.pow(d, -FSRS_W[12]) * (Math.pow(s + 1, FSRS_W[13]) - 1) * Math.exp(FSRS_W[14] * (1 - ret)));
    } else {
      const hard = r === 2 ? FSRS_W[15] : 1.0;
      const easy = r === 4 ? FSRS_W[16] : 1.0;
      s = s * (Math.exp(FSRS_W[8]) * (11 - d) * Math.pow(s, -FSRS_W[9]) * (Math.exp(FSRS_W[10] * (1 - ret)) - 1) * hard * easy + 1);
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
    updated_at_ms: nowMs,
    _syncPending: true,
  };
  return { card: updated, scheduled_days: days, scheduled_label: days > 0 ? `${days}일 후` : "10분 후" };
}
