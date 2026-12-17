// AUTO-GENERATED FROM TypeScript SSOT via scripts/compile_ts_ssot.mjs — DO NOT EDIT MANUALLY.
/**
 * Pure-Domain Official OPIc Background Survey (Part 1~3 Background + Q4~Q7 Min-12 Rule) ViewModel.
 * ZERO DOM, ZERO I/O, ZERO Timers — compiled to .js via scripts/compile_ts_ssot.mjs.
 */

import { normalizeSurveyTopicId } from "./v4-app-viewmodel.js";

export const OFFICIAL_SURVEY_SECTIONS                                       = [
  {
    id: "part1_3_background",
    shortLabelKo: "1~3 배경",
    titleKo: "Part 1~3 · 신분 · 거주 · 일상",
    hintKo: "직업·거주·가족 배경 (12개 합산 미포함)",
    minRequired: 1,
    countsTowardMin12: false,
  },
  {
    id: "q4_leisure",
    shortLabelKo: "Q4 여가",
    titleKo: "Q4 · 여가 활동",
    hintKo: "실전 최소 2개 이상 선택",
    minRequired: 2,
    countsTowardMin12: true,
  },
  {
    id: "q5_hobbies",
    shortLabelKo: "Q5 취미",
    titleKo: "Q5 · 취미 / 관심사",
    hintKo: "실전 최소 1개 이상 선택",
    minRequired: 1,
    countsTowardMin12: true,
  },
  {
    id: "q6_sports",
    shortLabelKo: "Q6 운동",
    titleKo: "Q6 · 운동",
    hintKo: "실전 최소 1개 ('운동 안 함' 선택 시 다른 운동과 자동 배타 · 운동 출제 제외)",
    minRequired: 1,
    countsTowardMin12: true,
  },
  {
    id: "q7_vacation",
    shortLabelKo: "Q7 휴가/출장",
    titleKo: "Q7 · 휴가 / 출장",
    hintKo: "실전 최소 1개 이상 선택",
    minRequired: 1,
    countsTowardMin12: true,
  },
];

export const NO_SPORTS_TOPIC_ID = "no_sports";

const TOPIC_TO_OFFICIAL_SECTION                                                    = {
  // Part 1~3: Occupation / Housing / Daily Background (excluded from Q4~Q7 12-item counter)
  work_office: "part1_3_background",
  commute_daily: "part1_3_background",
  work_training: "part1_3_background",
  home: "part1_3_background",
  family: "part1_3_background",
  parenting_family_outing: "part1_3_background",
  // Q4: Leisure Activities (min 2)
  movies: "q4_leisure",
  concerts: "q4_leisure",
  parks: "q4_leisure",
  cafe: "q4_leisure",
  shopping: "q4_leisure",
  beach: "q4_leisure",
  bars_pubs: "q4_leisure",
  driving: "q4_leisure",
  // Q5: Hobbies & Interests (min 1)
  music: "q5_hobbies",
  cooking: "q5_hobbies",
  reading_study: "q5_hobbies",
  pets: "q5_hobbies",
  personal_finance: "q5_hobbies",
  // Q6: Sports (min 1 — includes official "I do not participate in any sports")
  jogging: "q6_sports",
  gym_fitness: "q6_sports",
  racket_golf_swim: "q6_sports",
  camping_hiking: "q6_sports",
  no_sports: "q6_sports",
  // Q7: Vacations & Business Trips (min 1)
  staycation: "q7_vacation",
  travel_domestic: "q7_vacation",
  travel_overseas: "q7_vacation",
  business_trip: "q7_vacation",
};

const GROUP_FALLBACK_SECTION                                                    = {
  housing: "part1_3_background",
  occupation: "part1_3_background",
  people: "part1_3_background",
  leisure: "q4_leisure",
  entertainment: "q4_leisure",
  hobbies: "q5_hobbies",
  sports: "q6_sports",
  vacations: "q7_vacation",
};

/**
 * High-reuse "Office Worker 12" preset:
 * - Part 1~3 Background (3): home, work_office, family
 * - Q4~Q7 Official 12 (5+2+2+3 = 12): satisfies Q4>=2, Q5>=1, Q6>=1, Q7>=1 and total Q4~Q7 == 12.
 */
export const OFFICE_GUKRUL_12_TOPICS                    = [
  "home",
  "work_office",
  "family",
  "movies",
  "concerts",
  "parks",
  "cafe",
  "shopping",
  "music",
  "cooking",
  "jogging",
  "camping_hiking",
  "staycation",
  "travel_domestic",
  "travel_overseas",
];

export function resolveOfficialSurveySectionId(
  topicId                           ,
  fallbackSurveyGroup
)                          {
  const norm = normalizeSurveyTopicId(topicId);
  if (norm && TOPIC_TO_OFFICIAL_SECTION[norm]) return TOPIC_TO_OFFICIAL_SECTION[norm];
  const grp = String(fallbackSurveyGroup || "").trim().toLowerCase();
  if (grp && GROUP_FALLBACK_SECTION[grp]) return GROUP_FALLBACK_SECTION[grp];
  return "q4_leisure";
}

export function groupSurveyTopicsByOfficialSection                           (
  topics
)                            {
  const buckets = new Map                              ();
  for (const spec of OFFICIAL_SURVEY_SECTIONS) buckets.set(spec.id, []);
  const seen = new Set        ();
  for (const item of topics || []) {
    const id = normalizeSurveyTopicId(item?.topic_id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const secId = resolveOfficialSurveySectionId(id, item?.survey_group);
    buckets.get(secId) .push(item);
  }
  if (!seen.has(NO_SPORTS_TOPIC_ID)) {
    buckets.get("q6_sports") .push({
      topic_id: NO_SPORTS_TOPIC_ID,
      name_ko: "운동을 전혀 하지 않음",
      survey_group: "Sports",
    }     );
  }
  return OFFICIAL_SURVEY_SECTIONS.map((spec) => ({
    spec,
    topics: buckets.get(spec.id) || [],
  })).filter((g) => g.topics.length > 0);
}

/** Exclude non-question meta survey options (e.g. `no_sports`) from drill/exam question selection. */
export function stripNonQuestionSurveyIds(selectedIds                                      )           {
  return Array.from(
    new Set((selectedIds || []).map(normalizeSurveyTopicId).filter((id) => Boolean(id) && id !== NO_SPORTS_TOPIC_ID))
  );
}

/**
 * Pure toggle for Step 1 official survey chips enforcing Q6 mutual exclusion:
 * - Selecting `no_sports` clears all real Q6 sports (`jogging`, `gym_fitness`, `racket_golf_swim`, `camping_hiking`).
 * - Selecting any real Q6 sport clears `no_sports`.
 */
export function toggleOfficialSurveyTopic(
  selectedIds                                      ,
  topicId
)           {
  const next = new Set((selectedIds || []).map(normalizeSurveyTopicId).filter(Boolean));
  const tid = normalizeSurveyTopicId(topicId);
  if (!tid) return Array.from(next);
  if (next.has(tid)) {
    next.delete(tid);
    return Array.from(next);
  }
  if (tid === NO_SPORTS_TOPIC_ID) {
    for (const id of Array.from(next)) {
      if (id !== NO_SPORTS_TOPIC_ID && resolveOfficialSurveySectionId(id) === "q6_sports") {
        next.delete(id);
      }
    }
  } else if (resolveOfficialSurveySectionId(tid) === "q6_sports") {
    next.delete(NO_SPORTS_TOPIC_ID);
  }
  next.add(tid);
  return Array.from(next);
}

export function evaluateOfficialSurveySelection(
  selectedIds
)                           {
  const unique = Array.from(new Set((selectedIds || []).map(normalizeSurveyTopicId).filter(Boolean)));
  const counts                                          = {
    part1_3_background: 0,
    q4_leisure: 0,
    q5_hobbies: 0,
    q6_sports: 0,
    q7_vacation: 0,
  };
  const validUnique           = [];
  for (const id of unique) {
    // P1-02: Only registered official survey topics count toward Q1~Q7 quotas (ignore garbage IDs)
    const sec = TOPIC_TO_OFFICIAL_SECTION[id];
    if (!sec) continue;
    validUnique.push(id);
    counts[sec] += 1;
  }

  const sections                              = OFFICIAL_SURVEY_SECTIONS.map((spec) => {
    const count = counts[spec.id];
    return {
      id: spec.id,
      shortLabelKo: spec.shortLabelKo,
      count,
      minRequired: spec.minRequired,
      countsTowardMin12: spec.countsTowardMin12,
      met: count >= spec.minRequired,
    };
  });

  const part13Count = counts.part1_3_background;
  const q4to7Count = counts.q4_leisure + counts.q5_hobbies + counts.q6_sports + counts.q7_vacation;
  const q4to7Sections = sections.filter((s) => s.countsTowardMin12);
  const missingSectionsKo = sections
    .filter((s) => !s.met)
    .map((s) => `${s.shortLabelKo}(${s.minRequired}+)`);
  const meetsSectionMins = q4to7Sections.every((s) => s.met) && part13Count >= 1;
  const meetsOfficial12 = q4to7Count >= 12 && meetsSectionMins;

  let messageKo        ;
  if (validUnique.length === 0) {
    messageKo = "Part 1~3 배경과 Q4~Q7(합계 12개 이상)을 구분별로 선택해 주세요";
  } else if (meetsOfficial12) {
    messageKo = `실전 서베이 기준 충족! Q4~Q7 ${q4to7Count}/12개 · 배경 ${part13Count}개`;
  } else if (q4to7Count >= 12 && !meetsSectionMins) {
    messageKo = `Q4~Q7 ${q4to7Count}개 선택됨 · 최소 요건 부족: ${missingSectionsKo.join(", ")}`;
  } else {
    const need = Math.max(0, 12 - q4to7Count);
    const missSuffix = missingSectionsKo.length > 0 ? ` · 부족: ${missingSectionsKo.join(", ")}` : "";
    messageKo = `Q4~Q7 ${q4to7Count}/12개 (${need}개 더 선택 권장) · 배경 ${part13Count}개${missSuffix}`;
  }

  return {
    canStartApp: stripNonQuestionSurveyIds(validUnique).length > 0,
    totalCount: validUnique.length,
    part13Count,
    q4to7Count,
    meetsSectionMins,
    meetsOfficial12,
    sections,
    missingSectionsKo,
    messageKo,
  };
}

/**
 * Fail-closed Step 3 drill scoping: survey-type questions come ONLY from the user's selected surveys.
 * - comboType === "survey": strictly selected survey topics only (returns [] if empty or stale; never fails open).
 * - comboType === "" (mixed): selected survey topics + non-survey (unexpected/roleplay/advanced) topics only.
 * - comboType === "unexpected" | "roleplay" | "advanced": unchanged.
 */
const SPORTS_SURVEY_TOPICS = new Set(["gym_fitness", "jogging", "racket_golf_swim", "camping_hiking"]);

function hasNoSportsSelection(selectedSurveyIds                                      )          {
  if (!Array.isArray(selectedSurveyIds)) return false;
  return selectedSurveyIds.some((id) => normalizeSurveyTopicId(id) === "no_sports");
}

export function filterDrillsForUserSurveys                                                                                 (
  drills                                 ,
  selectedSurveyIds                                      ,
  comboType
)      {
  let list = Array.isArray(drills) ? [...drills] : [];
  if (list.length === 0) return list;
  const noSports = hasNoSportsSelection(selectedSurveyIds);
  if (noSports) {
    list = list.filter((d) => !SPORTS_SURVEY_TOPICS.has(normalizeSurveyTopicId(d?.topic_id || d?.tid)));
  }
  const selectedSet = new Set(stripNonQuestionSurveyIds(selectedSurveyIds));
  if (noSports) {
    for (const sp of SPORTS_SURVEY_TOPICS) selectedSet.delete(sp);
  }
  const ct = String(comboType || "").trim().toLowerCase();
  if (ct === "survey") {
    return list.filter((d) => selectedSet.has(normalizeSurveyTopicId(d?.topic_id || d?.tid)));
  }
  if (!ct) {
    return list.filter((d) => {
      const itemCt = String(d?.combo_type || d?.ct || "").trim().toLowerCase();
      return itemCt !== "survey" || selectedSet.has(normalizeSurveyTopicId(d?.topic_id || d?.tid));
    });
  }
  return list;
}

const ROLEPLAY_FALLBACK_TOPICS                    = [
  "business_trip", "concerts", "driving", "gatherings_celebrations", "gym_fitness",
  "health_hospital", "home", "hotel", "neighbors_appointments", "restaurants_food",
  "shopping", "travel_domestic", "travel_overseas",
];

export function buildStep3TopicFilterOptions                                (
  corpusTopics                                 ,
  selectedSurveyIds                                      ,
  comboFilter                ,
  drills
)                                      {
  const all = Array.isArray(corpusTopics) ? corpusTopics : [];
  const noSports = hasNoSportsSelection(selectedSurveyIds);
  const selectedSet = new Set(stripNonQuestionSurveyIds(selectedSurveyIds));
  if (noSports) {
    for (const sp of SPORTS_SURVEY_TOPICS) selectedSet.delete(sp);
  }
  const cf = String(comboFilter || "").trim().toLowerCase();

  if (cf === "survey") {
    const out = all.filter(
      (t) => t.category === "survey" && selectedSet.has(normalizeSurveyTopicId(t.topic_id))
    );
    return { allLabelKo: `내 서베이 전체 (${out.length}개)`, topics: out };
  }
  if (cf === "unexpected") {
    const out = all.filter((t) => t.category === "unexpected");
    return { allLabelKo: `돌발 전체 (${out.length}개)`, topics: out };
  }
  if (cf === "advanced") {
    const out = all.filter((t) => t.category === "advanced" || t.category === "advanced_issue");
    return { allLabelKo: `비교·이슈 전체 (${out.length}개)`, topics: out };
  }
  if (cf === "roleplay") {
    // Always preserve full roleplay topic catalog so selecting 1 RP topic never collapses the dropdown.
    const rpTids = new Set        (ROLEPLAY_FALLBACK_TOPICS);
    if (Array.isArray(drills)) {
      for (const d of drills) {
        const dct = String(d?.combo_type || d?.ct || "").toLowerCase();
        if (dct === "roleplay") rpTids.add(normalizeSurveyTopicId(d?.topic_id || d?.tid));
      }
    }
    if (noSports) {
      for (const sp of SPORTS_SURVEY_TOPICS) rpTids.delete(sp);
    }
    const out = all.filter((t) => rpTids.has(normalizeSurveyTopicId(t.topic_id)));
    return { allLabelKo: `롤플레이 전체 (${out.length}개)`, topics: out };
  }
  const mixed = all.filter((t) => {
    const tid = normalizeSurveyTopicId(t.topic_id);
    if (noSports && SPORTS_SURVEY_TOPICS.has(tid)) return false;
    return t.category !== "survey" || selectedSet.has(tid);
  });
  return { allLabelKo: `실전 범위 전체 (${mixed.length}개)`, topics: mixed };
}

//# sourceURL=web/src/v4-survey-viewmodel.ts
