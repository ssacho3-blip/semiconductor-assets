/**
 * Offline Step 4 CBT Exam Builder & Honest Acoustic Report Helper (v4.4.0).
 * Keeps offline-core.js under the 450-LOC static gate while building survey-scoped
 * 12/15-question exams from corpus_pack_v4.json and computing zero-fabrication
 * acoustic deductions when running standalone (PWA / Android APK).
 */

export const DEFAULT_OFFLINE_QUESTIONS = [
  { question_id: "Q01", combo_type: "warmup", combo_role: "intro", topic: "intro", prompt_en: "Let's start the interview now. Tell me a little bit about yourself.", prompt_hint_ko: "Q1 자기소개 (채점 미반영 워밍업 · 45초 담백한 소개)", expected_tense: "present" },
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

let cachedOfflineCorpusPack = null;

export function setCachedOfflineCorpusPack(pack) {
  if (pack && typeof pack === "object") cachedOfflineCorpusPack = pack;
}

export function getCachedOfflineCorpusPack() {
  return cachedOfflineCorpusPack;
}

function normalizeTopicKey(raw) {
  const k = String(raw || "").trim().toLowerCase();
  return k === "travel" ? "travel_domestic" : k;
}

function toExamQuestion(drill, qNo) {
  const role = String(drill.role || drill.combo_role || "description");
  const expectedTense =
    role === "past" || role === "rp_past"
      ? "past"
      : role === "compare" || role === "issue"
        ? "mixed"
        : "present";
  return {
    question_id: `Q${String(qNo).padStart(2, "0")}`,
    source_question_id: String(drill.id || drill.question_id || ""),
    combo_type: String(drill.ct || drill.combo_type || "survey"),
    combo_role: role,
    topic: String(drill.tid || drill.topic || "home"),
    prompt_en: String(drill.en || drill.prompt_en || "").trim(),
    prompt_hint_ko: String(drill.ko || drill.prompt_hint_ko || "").trim(),
    expected_tense: expectedTense,
  };
}

function pickTopicCombo(drills, topicId, roles, count, difficulty = 5, seed = 0, usedGlobal = new Set()) {
  const allPool = drills.filter((d) => String(d.tid || "") === topicId && d.ct !== "roleplay" && String(d.en || "").trim());
  const dVal = Math.max(1, Math.min(6, Number(difficulty || 5)));
  const diffPool = allPool.filter((d) => Number(d.dmin || 2) <= dVal && dVal <= Number(d.dmax || 6));
  // Strict difficulty ceiling for Level <= 3 (IM1/IL): never pull dmin > dVal when pool is sparse.
  const pool = dVal <= 3 || diffPool.length >= count ? diffPool : [...diffPool, ...allPool.filter((d) => !diffPool.includes(d))];
  const picked = [];
  for (const role of roles) {
    const matches = pool.filter((d) => String(d.role || "") === role && !usedGlobal.has(d.id));
    if (matches.length > 0) {
      const match = matches[Math.abs(seed + picked.length) % matches.length];
      usedGlobal.add(match.id);
      picked.push(match);
    }
    if (picked.length >= count) break;
  }
  for (const d of pool) {
    if (picked.length >= count) break;
    if (!usedGlobal.has(d.id)) {
      usedGlobal.add(d.id);
      picked.push(d);
    }
  }
  return picked;
}

const SPORTS_SURVEY_TOPICS = new Set(["gym_fitness", "jogging", "racket_golf_swim", "camping_hiking"]);

function pickRoleplayTriple(drills, seed, excludeSports = false, maxDifficulty = 6) {
  const rp = drills.filter((d) =>
    d.ct === "roleplay" &&
    String(d.en || "").trim() &&
    (!excludeSports || !SPORTS_SURVEY_TOPICS.has(normalizeTopicKey(d.tid)))
  );
  const groups = new Map();
  for (const d of rp) {
    const base = String(d.id || "").replace(/_q1[123]$/, "");
    if (!groups.has(base)) groups.set(base, {});
    const slot = groups.get(base);
    if (d.role === "rp_ask") slot.q11 = d;
    else if (d.role === "rp_problem") slot.q12 = d;
    else if (d.role === "rp_past") slot.q13 = d;
  }
  const allComplete = Array.from(groups.values()).filter((g) => g.q11 && g.q12 && g.q13);
  const diffComplete = allComplete.filter((g) =>
    Number(g.q11.dmin || 2) <= maxDifficulty &&
    Number(g.q12.dmin || 2) <= maxDifficulty &&
    Number(g.q13.dmin || 2) <= maxDifficulty
  );
  const complete = diffComplete.length > 0 ? diffComplete : allComplete;
  if (complete.length === 0) return [];
  const chosen = complete[Math.abs(seed) % complete.length];
  return [chosen.q11, chosen.q12, chosen.q13];
}

/**
 * Build a 12-question (diff <= 2) or 15-question (diff >= 3) authentic OPIc question array
 * from corpus_pack_v4.json honoring Step 1 selectedSurveys + survey_group exclusivity.
 * Falls back per slot to fallbackQuestions if corpus pack is absent or incomplete.
 */
export function buildOfflineExamQuestionsFromCorpus(
  pack,
  selectedSurveys,
  difficulty = 5,
  fallbackQuestions = [],
  seed = Date.now()
) {
  const total = Number(difficulty || 5) <= 2 ? 12 : 15;
  const fallbacks = Array.isArray(fallbackQuestions) ? fallbackQuestions : [];
  if (!pack || !Array.isArray(pack.topics) || !Array.isArray(pack.drills) || pack.drills.length === 0) {
    return fallbacks.slice(0, total);
  }

  const byId = new Map(pack.topics.map((t) => [String(t.id || "").toLowerCase(), t]));
  const surveyAll = pack.topics.filter((t) => t.cat === "survey");
  const rawList = Array.isArray(selectedSurveys) ? selectedSurveys : [];
  const hasNoSports = rawList.some((k) => normalizeTopicKey(k) === "no_sports");
  const normalizedSelected = Array.from(
    new Set(
      rawList
        .map(normalizeTopicKey)
        .filter((k) => Boolean(k) && k !== "no_sports" && (!hasNoSports || !SPORTS_SURVEY_TOPICS.has(k)))
    )
  );

  // Rotate starting offset among user's selected surveys so repeated mocks vary naturally.
  // Strictly pick from user's selected surveys (distinct survey_group first); when selection is empty/stale,
  // use the explicit selection-agnostic default pair ("home", "cafe") matching backend ExamService parity.
  const userSurveyTopics = normalizedSelected.map((id) => byId.get(id)).filter((t) => t && t.cat === "survey");
  const rot = userSurveyTopics.length > 0 ? Math.abs(seed) % userSurveyTopics.length : 0;
  const rotatedUserSurveys = [...userSurveyTopics.slice(rot), ...userSurveyTopics.slice(0, rot)];
  const defaultFallbackTopics = ["home", "cafe"].map((id) => byId.get(id)).filter((t) => t && t.cat === "survey");
  const candidateSurveys =
    rotatedUserSurveys.length > 0
      ? rotatedUserSurveys
      : defaultFallbackTopics.length > 0
        ? defaultFallbackTopics
        : surveyAll;

  const chosenSurveys = [];
  const usedGroups = new Set();
  for (const t of candidateSurveys) {
    const grp = String(t.grp || t.id);
    if (usedGroups.has(grp)) continue;
    usedGroups.add(grp);
    chosenSurveys.push(t.id);
    if (chosenSurveys.length >= 2) break;
  }
  for (const t of candidateSurveys) {
    if (chosenSurveys.length >= 2) break;
    if (!chosenSurveys.includes(t.id)) chosenSurveys.push(t.id);
  }

  const unexpectedTopics = pack.topics.filter((t) => t.cat === "unexpected");
  const unexpTopic =
    unexpectedTopics.length > 0 ? unexpectedTopics[Math.abs(seed) % unexpectedTopics.length].id : null;

  const advDrills = pack.drills.filter((d) => d.ct === "advanced" && String(d.en || "").trim());
  const advCompare = advDrills.filter((d) => d.role === "compare");
  const advIssue = advDrills.filter((d) => d.role === "issue");

  const q1 = fallbacks[0] || {
    question_id: "Q01",
    combo_type: "warmup",
    combo_role: "intro",
    topic: "intro",
    prompt_en: "Let's start the interview now. Tell me a little bit about yourself.",
    prompt_hint_ko: "Q1 자기소개 (채점 미반영 워밍업 · 45초 담백한 소개)",
    expected_tense: "present",
  };

  const built = [q1];
  const usedGlobal = new Set();
  const s1 = chosenSurveys[0] ? pickTopicCombo(pack.drills, chosenSurveys[0], ["description", "routine", "past"], 3, difficulty, seed, usedGlobal) : [];
  const s2 = chosenSurveys[1]
    ? pickTopicCombo(pack.drills, chosenSurveys[1], ["description", "routine", "past"], 3, difficulty, seed + 1, usedGlobal)
    : (chosenSurveys[0] ? pickTopicCombo(pack.drills, chosenSurveys[0], ["compare", "past", "routine"], 3, difficulty, seed + 2, usedGlobal) : []);
  const unexpCount = total === 12 ? 3 : 3;
  const u1 = unexpTopic ? pickTopicCombo(pack.drills, unexpTopic, ["description", "routine", "past"], unexpCount, difficulty, seed + 3, usedGlobal) : [];
  let rp = [];
  const dVal = Number(difficulty || 5);
  if (dVal <= 2) {
    // Level 1~2 (12Q): Q10~Q11 beginner RP ask + simple survey/unexpected drill (zero dmin=3 violations)
    const rpTriple = pickRoleplayTriple(pack.drills, seed, hasNoSports, dVal);
    const rpAskOnly = rpTriple.filter((d) => Number(d.dmin || 2) <= dVal);
    const u2Topic = unexpectedTopics.length > 1 ? unexpectedTopics[(Math.abs(seed) + 1) % unexpectedTopics.length].id : unexpTopic;
    const extraNeed = Math.max(0, total - 1 - s1.length - s2.length - u1.length - rpAskOnly.length);
    const u2 = u2Topic && extraNeed > 0 ? pickTopicCombo(pack.drills, u2Topic, ["description", "routine", "past"], extraNeed, difficulty, seed + 4, usedGlobal) : [];
    rp = [...rpAskOnly, ...u2];
  } else {
    rp = pickRoleplayTriple(pack.drills, seed, hasNoSports, dVal);
  }
  const adv = [];
  if (total === 15) {
    if (dVal <= 3) {
      // Level 3 (IM1/3-3) must never inject dmin>=4 advanced Q14-15 prompts; use level-appropriate 2-combo.
      const extraSurvey = candidateSurveys.map((t) => t.id).find((id) => !chosenSurveys.includes(id));
      if (extraSurvey) {
        adv.push(...pickTopicCombo(pack.drills, extraSurvey, ["description", "past", "routine"], 2, difficulty, seed + 5, usedGlobal));
      }
      if (adv.length < 2 && unexpectedTopics.length > 0) {
        const u2Topic = unexpectedTopics.length > 1 ? unexpectedTopics[(Math.abs(seed) + 1) % unexpectedTopics.length].id : unexpTopic;
        if (u2Topic) adv.push(...pickTopicCombo(pack.drills, u2Topic, ["description", "past", "routine"], 2 - adv.length, difficulty, seed + 6, usedGlobal));
      }
      if (adv.length < 2 && chosenSurveys[0]) {
        adv.push(...pickTopicCombo(pack.drills, chosenSurveys[0], ["past", "routine", "description"], 2 - adv.length, difficulty, seed + 7, usedGlobal));
      }
    } else {
      const diffAdv = advDrills.filter((d) => Number(d.dmin || 4) <= dVal && dVal <= Number(d.dmax || 6));
      const useCompare = (diffAdv.length ? diffAdv : advDrills).filter((d) => d.role === "compare");
      const useIssue = (diffAdv.length ? diffAdv : advDrills).filter((d) => d.role === "issue");
      const issueByTopic = new Map();
      for (const q of useIssue) {
        const k = String(q.tid || "");
        if (!issueByTopic.has(k)) issueByTopic.set(k, q);
      }
      const paired = useCompare.filter((c) => issueByTopic.has(String(c.tid || ""))).map((c) => [c, issueByTopic.get(String(c.tid || ""))]);
      if (paired.length > 0) {
        const [cPick, iPick] = paired[Math.abs(seed) % paired.length];
        adv.push(cPick, iPick);
      } else {
        if (useCompare.length > 0) adv.push(useCompare[Math.abs(seed) % useCompare.length]);
        if (useIssue.length > 0) adv.push(useIssue[Math.abs(seed) % useIssue.length]);
      }
    }
  }

  for (const d of [...s1, ...s2, ...u1, ...rp, ...adv]) {
    if (built.length >= total) break;
    built.push(toExamQuestion(d, built.length + 1));
  }
  if (built.length < total && dVal <= 3) {
    // Sparse single-topic fallback for Level <= 3: fill strictly from dmin<=dVal non-advanced corpus drills.
    const extraTids = [...candidateSurveys.map((t) => t.id), ...unexpectedTopics.map((t) => t.id), "home", "cafe", "parks"];
    for (const cid of extraTids) {
      if (built.length >= total) break;
      if (hasNoSports && SPORTS_SURVEY_TOPICS.has(normalizeTopicKey(cid))) continue;
      for (const extra of pickTopicCombo(pack.drills, cid, ["description", "routine", "past"], total - built.length, difficulty, seed + 8, usedGlobal)) {
        if (built.length >= total) break;
        built.push(toExamQuestion(extra, built.length + 1));
      }
    }
  }
  while (built.length < total) {
    const fb = fallbacks[built.length] || fallbacks[fallbacks.length - 1] || q1;
    if (dVal <= 3 && String(fb?.combo_type || "") === "advanced") break;
    built.push({ ...fb, question_id: `Q${String(built.length + 1).padStart(2, "0")}` });
  }
  return built.slice(0, total);
}

/**
 * Compute honest, zero-fabrication Step 4 offline report summary & Top-2 deductions.
 * Skips non-graded Q1 (intro) so Step 2 reinforcement always targets real exam topics.
 */
export function buildOfflineExamReportSummary(sess) {
  const answers = Array.isArray(sess?.answers) ? sess.answers : [];
  const scored = [];
  let recordedCount = 0;
  let totalActiveMs = 0;
  let totalDurationS = 0;

  for (const ans of answers) {
    const qNo = Number(ans?.question_no || 0);
    const topicId = String(ans?.topic_id || ans?.report?.topic || "home").trim().toLowerCase() || "home";
    const durS = Math.max(0, Number(ans?.duration_s || 0));
    const activeMs = Math.max(0, Number(ans?.active_speech_ms || 0));
    const hasAudio = Boolean(ans?.has_audio);
    const wc = Number(ans?.report?.word_count || 0);

    if (hasAudio) recordedCount += 1;
    totalActiveMs += activeMs;
    totalDurationS += durS;

    if (qNo === 1 || topicId === "intro") continue;

    const tg = String(sess?.target_grade || "IH").trim().toUpperCase();
    const minRecWords = { IL: 25, IM1: 40, IM2: 60, IM3: 70, IH: 80, AL: 100 }[tg] || 60;
    const lowWcCutoff = Math.min(35, Math.max(20, minRecWords - 10));
    let reason = "";
    let severity = 0;
    if (wc > 0 && wc < lowWcCutoff) {
      reason = `Q${qNo} 발화 분량 부족 (${wc}단어 — ${tg} 목표 최소 ${minRecWords}단어 이상 권장)`;
      severity = 95 - wc;
    } else if (hasAudio && activeMs === 0) {
      reason = `Q${qNo} 녹음 무음 또는 음성 측정 불가 (마이크 입력 확인 후 재연습 권장)`;
      severity = 92;
    } else if (hasAudio && activeMs > 0 && activeMs < 25000) {
      reason = `Q${qNo} 실제 발화 시간 부족 (${Math.round(activeMs / 1000)}초 — 40초 이상 권장)`;
      severity = 85 - Math.round(activeMs / 1000);
    } else if (!hasAudio && wc === 0) {
      reason = `Q${qNo} 음성 녹음 근거 미확보`;
      severity = 90;
    }

    if (reason) {
      scored.push({
        severity,
        item: {
          question_no: qNo,
          topic_id: topicId,
          summary_ko: reason,
          step2_action: `/step2?topic=${topicId}&from=q${qNo}`,
        },
      });
    }
  }

  scored.sort((a, b) => b.severity - a.severity || a.item.question_no - b.item.question_no);
  const topDeductions = scored.slice(0, 2).map((x) => x.item);
  const answered = answers.length;
  const avgActiveSec = recordedCount > 0 ? Math.round(totalActiveMs / recordedCount / 1000) : 0;
  const avgDurationSec = answered > 0 ? Math.round(totalDurationS / answered) : 0;

  const gradeNotice =
    recordedCount > 0
      ? `오프라인 녹음 ${recordedCount}/${answered}문항 저장됨 · 평균 실제 발화 ${avgActiveSec}초 (정밀 등급·STT 채점은 AI 서버 연결 시 자동 분석)`
      : "오프라인 규칙 진단 (예상 등급 미산출 · AI 서버 연결 시 정밀 분석)";

  return {
    top_deductions: topDeductions,
    acoustic_summary: {
      recorded_count: recordedCount,
      answered_count: answered,
      avg_active_speech_s: avgActiveSec,
      avg_duration_s: avgDurationSec,
    },
    grade_notice: gradeNotice,
  };
}

/**
 * Rebuild Q8..Q12 or Q8..Q15 cleanly after Q7 difficulty gate changes (12 <-> 15 switch),
 * preserving Q1..Q7 verbatim so roleplay combos are never duplicated or truncated.
 */
export function rebuildOfflineQuestionsAfterQ7Gate(
  pack,
  selectedSurveys,
  nextDifficulty,
  existingQuestions = [],
  fallbackQuestions = DEFAULT_OFFLINE_QUESTIONS,
  seed = Date.now()
) {
  const clampedDiff = Math.max(1, Math.min(6, Number(nextDifficulty || 5)));
  const total = clampedDiff <= 2 ? 12 : 15;
  const fresh = buildOfflineExamQuestionsFromCorpus(pack, selectedSurveys, clampedDiff, fallbackQuestions, seed);
  const kept = Array.isArray(existingQuestions) && existingQuestions.length >= 7 ? existingQuestions.slice(0, 7) : fresh.slice(0, 7);
  const tail = fresh.slice(7, total).map((q, idx) => ({
    ...q,
    question_id: `Q${String(8 + idx).padStart(2, "0")}`,
  }));
  return [...kept, ...tail].slice(0, total);
}

/**
 * Format stored offline exam sessions identically to GET /api/v1/sessions/{profile_id}.
 */
export function listOfflineExamSessions(sessionsMap) {
  const items = Object.values(sessionsMap && typeof sessionsMap === "object" ? sessionsMap : {})
    .filter((s) => s && s.session_id)
    .map((s) => ({
      session_id: String(s.session_id),
      phase: String(s.state?.phase || "RECORDING"),
      initial_difficulty: Number(s.state?.initial_difficulty || 5),
      adjusted_difficulty: s.state?.adjusted_difficulty ?? null,
      total_questions: Number(s.total_questions || (s.questions || []).length || 15),
      answered_count: Array.isArray(s.answers) ? s.answers.length : 0,
      created_at_ms: Number(s.created_at_ms || 0),
      updated_at_ms: Number(s.updated_at_ms || s.created_at_ms || 0),
    }))
    .sort((a, b) => (b.updated_at_ms || b.created_at_ms) - (a.updated_at_ms || a.created_at_ms));
  return { sessions: items };
}
