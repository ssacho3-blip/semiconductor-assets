/**
 * Tab 2 View: Anti-Memorization 4-Block Skeleton + Curveball + Roleplay 4-Slot/Multi-Turn
 * + Speak Pattern Drill + Praktika Story-from-Text + ELSA Minimal Pairs & OPIcNoJam Fillers.
 */

import { computeSkeletonVisibility } from "./voxprep-viewmodel.js";
import { $, apiJson, escapeHtml, showToast } from "./api-client.js";
import { speakEnglishText } from "./audio-bridge.js";

export function initDrillView({ getProfileId, onActivityChanged, onProfileChanged }) {
  let blindLevel = 1;
  let lastSkeletonData = null;
  let curveballSeed = 0;

  function renderSkeletonOutput() {
    const out = $("skeletonDrillOutput");
    if (!out || !lastSkeletonData) return;
    const vis = computeSkeletonVisibility(blindLevel);
    const sk = lastSkeletonData.skeleton_4block;
    const tags = (lastSkeletonData.diagnostic_tags || [])
      .map((t) => `<span class="tag tag-warn">${escapeHtml(t)}</span>`)
      .join(" ");

    out.innerHTML = `
      <div class="action-bar">${tags} <span class="tag tag-accent">${escapeHtml(vis.guideLabel)}</span></div>
      <div class="rewrite-box"><strong>1단계 단순화 (${escapeHtml(lastSkeletonData.current_grade)}):</strong><br/>${escapeHtml(lastSkeletonData.step1_simple_rewrite)}</div>
      <div class="rewrite-box step2"><strong>2단계 업그레이드 (${escapeHtml(lastSkeletonData.step2_target_tier)}):</strong><br/>${escapeHtml(lastSkeletonData.step2_target_rewrite)}</div>
      <div class="skeleton-grid">
        <div class="skeleton-tile"><div class="tile-k">1. MAIN POINT</div><div class="tile-v">${vis.showMainPoint ? escapeHtml(sk.main_point) : "[Lv.3 블라인드 — 즉흥 발화]"}</div></div>
        <div class="skeleton-tile"><div class="tile-k">2. 3 KEYWORDS</div><div class="tile-v">${vis.showKeywords ? escapeHtml((sk.keywords || []).join(" · ")) : "[Lv.3 블라인드]"}</div></div>
        <div class="skeleton-tile"><div class="tile-k">3. DETAIL PROMPT</div><div class="tile-v">${vis.showDetailAndClosing ? escapeHtml(sk.detail_prompt) : "[블라인드 모드 — 키워드 확장]"}</div></div>
        <div class="skeleton-tile"><div class="tile-k">4. CLOSING BRIDGE</div><div class="tile-v">${vis.showDetailAndClosing ? escapeHtml(sk.closing_bridge) : "[블라인드 모드 — 자연 마무리]"}</div></div>
      </div>
    `;
  }

  async function loadPatterns(gradeFilter = "") {
    const box = $("patternDrillList");
    if (!box) return;
    try {
      const qs = gradeFilter ? `?grade=${encodeURIComponent(gradeFilter)}` : "";
      const items = await apiJson(`/api/v1/drills/patterns${qs}`, {}, getProfileId());
      box.innerHTML = items
        .map(
          (p) => `
        <div class="pattern-card" data-pattern-id="${escapeHtml(p.pattern_id)}">
          <div class="card-head m-0">
            <span class="tag tag-accent">${escapeHtml(p.grade_band)} · ${escapeHtml(p.category)}</span>
            <button type="button" class="btn" data-speak-text="${escapeHtml(p.practice_sentence_en)}">발음 듣기</button>
          </div>
          <div class="fsrs-expr">${escapeHtml(p.chunk_en)}</div>
          <div class="text-muted-sm"><strong>Learn:</strong> ${escapeHtml(p.meaning_ko)} — ${escapeHtml(p.learn_tip_ko)}</div>
          <div class="fsrs-ex"><strong>Practice:</strong> ${escapeHtml(p.practice_sentence_en)}</div>
          <div class="text-muted-sm"><strong>Apply:</strong> ${escapeHtml(p.apply_prompt_en)}</div>
          <div class="action-bar m-0">
            <button type="button" class="btn btn-good" data-complete-pattern="${escapeHtml(p.pattern_id)}">3회 소리내어 완료 (+3문장)</button>
          </div>
        </div>`,
        )
        .join("");

      box.querySelectorAll("[data-speak-text]").forEach((btn) => {
        btn.addEventListener("click", () => speakEnglishText(btn.dataset.speakText, 0.95));
      });
      box.querySelectorAll("[data-complete-pattern]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          btn.disabled = true;
          try {
            await apiJson(
              "/api/v1/progress/record",
              {
                method: "POST",
                body: JSON.stringify({
                  profile_id: getProfileId(),
                  sentences_delta: 3,
                  patterns_delta: 1,
                }),
              },
              getProfileId(),
            );
            btn.textContent = "완료 기록됨 (+3문장)";
            showToast("패턴 연습 완료! 오늘 발화 +3문장이 기록되었습니다.", "good");
            onActivityChanged?.();
          } catch (err) {
            btn.disabled = false;
            showToast(`패턴 완료 기록 실패: ${err.message}`, "crit");
          }
        });
      });
    } catch (err) {
      box.innerHTML = `<div class="rewrite-box alert-crit">패턴 로드 실패: ${escapeHtml(err.message)}</div>`;
    }
  }

  async function loadPhonemesAndFillers() {
    const pairBox = $("minimalPairList");
    const fillerBox = $("fillerReactionList");
    if (!pairBox || !fillerBox) return;
    try {
      const data = await apiJson("/api/v1/drills/phoneme-pairs", {}, getProfileId());
      if ($("gopDisclosureBanner")) {
        $("gopDisclosureBanner").textContent = `GOP 상태: ${data.gop_engine_status} — ${data.gop_disclosure_ko}`;
      }
      pairBox.innerHTML = (data.minimal_pairs || [])
        .map(
          (m) => `
        <div class="pattern-card">
          <div class="card-head m-0">
            <strong>${escapeHtml(m.contrast_label)} (${escapeHtml(m.phoneme_pair)})</strong>
            <button type="button" class="btn" data-speak-text="${escapeHtml(m.drill_sentence_en)}">예문 듣기</button>
          </div>
          <div class="pair-compare">
            <span>${escapeHtml(m.word_a)} ${escapeHtml(m.ipa_a)}</span>
            <span>vs</span>
            <span>${escapeHtml(m.word_b)} ${escapeHtml(m.ipa_b)}</span>
          </div>
          <div class="text-muted-sm">${escapeHtml(m.mouth_tip_ko)}</div>
          <div class="fsrs-ex">${escapeHtml(m.drill_sentence_en)}</div>
        </div>`,
        )
        .join("");

      fillerBox.innerHTML = (data.fillers_and_reactions || [])
        .map(
          (f) => `
        <div class="pattern-card">
          <div class="card-head m-0">
            <span class="tag tag-good">${escapeHtml(f.kind)}</span>
            <button type="button" class="btn" data-speak-text="${escapeHtml(f.usage_example_en)}">억양 듣기</button>
          </div>
          <div class="fsrs-expr">${escapeHtml(f.phrase_en)}</div>
          <div class="text-muted-sm">${escapeHtml(f.meaning_ko)}</div>
          <div class="fsrs-ex">${escapeHtml(f.usage_example_en)}</div>
        </div>`,
        )
        .join("");

      [...pairBox.querySelectorAll("[data-speak-text]"), ...fillerBox.querySelectorAll("[data-speak-text]")].forEach((b) => {
        b.addEventListener("click", () => speakEnglishText(b.dataset.speakText, 0.92));
      });
    } catch (err) {
      pairBox.innerHTML = `<div class="rewrite-box alert-crit">발음 드릴 로드 실패: ${escapeHtml(err.message)}</div>`;
    }
  }

  document.querySelectorAll("[data-blind]").forEach((chip) => {
    chip.addEventListener("click", () => {
      blindLevel = Number(chip.dataset.blind);
      document.querySelectorAll("[data-blind]").forEach((c) => c.classList.toggle("selected", c === chip));
      renderSkeletonOutput();
    });
  });

  $("runSkeletonDrillBtn")?.addEventListener("click", async () => {
    try {
      lastSkeletonData = await apiJson(
        "/api/v1/drills/skeleton",
        {
          method: "POST",
          body: JSON.stringify({
            profile_id: getProfileId(),
            topic: $("drillTopic").value,
            transcript: $("drillTranscriptInput").value.trim(),
            current_grade: $("drillCurrentGrade").value,
            target_grade: $("drillTargetGrade").value,
          }),
        },
        getProfileId(),
      );
      renderSkeletonOutput();
    } catch (err) {
      $("skeletonDrillOutput").innerHTML = `<div class="rewrite-box alert-crit">${escapeHtml(err.message)}</div>`;
    }
  });

  $("pickCurveballBtn")?.addEventListener("click", async () => {
    try {
      const cb = await apiJson(`/api/v1/drills/curveball?seed=${curveballSeed}`, {}, getProfileId());
      curveballSeed += 1;
      const box = $("curveballBox");
      box.classList.remove("hidden");
      box.innerHTML = `
        <div class="prompt-en">[돌발 · ${escapeHtml(cb.topic)}] ${escapeHtml(cb.prompt_en)}</div>
        <div class="prompt-ko">${escapeHtml(cb.prompt_hint_ko)} · 뱅크 총 ${cb.total_bank_questions}문항</div>
      `;
    } catch (err) {
      showToast(`돌발 질문 로드 실패: ${err.message}`, "crit");
    }
  });

  $("runRoleplayBtn")?.addEventListener("click", async () => {
    try {
      const res = await apiJson(
        "/api/v1/drills/roleplay",
        {
          method: "POST",
          body: JSON.stringify({
            question_kind: $("rpKind").value,
            transcript: $("rpTranscriptInput").value.trim(),
            difficulty: Number($("rpDifficulty").value),
          }),
        },
        getProfileId(),
      );
      const slots = Object.entries(res.detected_slots || {})
        .map(([k, v]) => `<span class="tag ${v ? "tag-good" : "tag-crit"}">${escapeHtml(k)}: ${v ? "OK" : "누락"}</span>`)
        .join(" ");
      $("roleplayOutput").innerHTML = `
        <div class="rewrite-box ${res.passed ? "" : "alert-crit"}">
          <strong>검증 결과: ${res.passed ? "PASS" : "FAIL"}</strong> (${escapeHtml((res.reason_codes || []).join(", ") || "ALL_SLOTS_SATISFIED")})
          <div class="action-bar">${slots}</div>
        </div>
      `;
    } catch (err) {
      $("roleplayOutput").innerHTML = `<div class="rewrite-box alert-crit">${escapeHtml(err.message)}</div>`;
    }
  });

  $("runRoleplayFollowupBtn")?.addEventListener("click", async () => {
    try {
      const res = await apiJson(
        "/api/v1/drills/roleplay/followup",
        {
          method: "POST",
          body: JSON.stringify({
            question_kind: $("rpKind").value,
            transcript: $("rpTranscriptInput").value.trim(),
            difficulty: Number($("rpDifficulty").value),
          }),
        },
        getProfileId(),
      );
      $("roleplayFollowupOutput").innerHTML = `
        <div class="rewrite-box step2">
          <strong>EVA 후속 압박 질문:</strong><br/>${escapeHtml(res.eva_followup_en)}<br/>
          <span class="text-muted-sm">코치 힌트: ${escapeHtml(res.coach_hint_ko)}</span>
        </div>
      `;
      speakEnglishText(res.eva_followup_en, 1.0);
    } catch (err) {
      $("roleplayFollowupOutput").innerHTML = `<div class="rewrite-box alert-crit">${escapeHtml(err.message)}</div>`;
    }
  });

  // Praktika: Custom Note/CV -> Story Bank + Tailored 3-Combo Generator
  $("generateStoryComboBtn")?.addEventListener("click", async () => {
    try {
      const res = await apiJson(
        "/api/v1/drills/story-from-text",
        {
          method: "POST",
          body: JSON.stringify({
            profile_id: getProfileId(),
            title: $("storySourceTitle").value.trim(),
            raw_text: $("storySourceText").value.trim(),
            save_to_profile: true,
          }),
        },
        getProfileId(),
      );
      const combosHtml = (res.custom_3combo || [])
        .map(
          (c) => `
        <div class="skeleton-tile">
          <div class="tile-k">COMBO ${c.step} · ${escapeHtml(c.combo_role.toUpperCase())} (${escapeHtml(c.expected_tense)})</div>
          <div class="tile-v"><strong>${escapeHtml(c.prompt_en)}</strong><br/><span class="text-muted-sm">${escapeHtml(c.prompt_hint_ko)}</span></div>
        </div>`,
        )
        .join("");
      $("storyComboOutput").innerHTML = `
        <div class="rewrite-box step2">
          <strong>감지 주제: ${escapeHtml(res.detected_topic)}</strong> · 추출 키워드: ${escapeHtml((res.extracted_keywords || []).join(", "))}
          ${res.saved_to_profile ? '<span class="tag tag-good">Story Bank 자동 저장됨</span>' : '<span class="tag">기존 스토리 유지</span>'}
        </div>
        <div class="skeleton-grid">${combosHtml}</div>
      `;
      showToast(
        res.saved_to_profile ? "맞춤 스토리와 3단 콤보가 Story Bank에 저장되었습니다." : "맞춤 3단 콤보가 생성되었습니다.",
        "good",
      );
      onProfileChanged?.();
    } catch (err) {
      $("storyComboOutput").innerHTML = `<div class="rewrite-box alert-crit">${escapeHtml(err.message)}</div>`;
    }
  });

  $("patternGradeFilter")?.addEventListener("change", (ev) => {
    loadPatterns(ev.target.value);
  });

  loadPatterns("");
  loadPhonemesAndFillers();
}
