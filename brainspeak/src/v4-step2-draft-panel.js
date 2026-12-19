/**
 * V4.3 Step 2 Q&A Script Builder & Library Panel Renderer.
 * Flow: 1. Pick Step 1 Survey Topic -> 2. Pick Role & Concrete OPIc Question (2 shown + More) -> 3. Answer & Build Script.
 */

import { apiJson, escapeHtml, getApiBaseUrl, isOfflineFallbackActive, isStaticHostedOrigin, showToast } from "./api-client.js";
import { generateByokScript, isByokActive } from "./byok-ai-client.js";
import { speakEnglishText, stopActiveSpeech } from "./speech-playback.js";
import { buildStep2RoleOptions, formatTopicLabelKo, mapDrillRoleToStudioRole, Q1_SELF_INTRO_TEMPLATE, toggleKeywordInList } from "./v4-app-viewmodel.js";

const ROLE_BADGE_KO = {
  description: "묘사",
  routine: "루틴",
  past: "기억 경험",
  compare: "비교",
  roleplay: "롤플레이",
  issue: "사회 이슈",
};

export function buildStep2DraftLibraryHtml({
  state,
  profileTargetGrade,
  scripts,
  scopedScripts = null,
  surveyScriptsCount = 0,
  extraScriptsCount = 0,
  libScope = "survey",
  visibleScripts,
  bedtimeOnly,
  personalCards,
  topicOptions = [],
  prefillContext = null,
  questionPicker = { visible: [], totalCount: 0, hasMore: false },
  drillsLoadState = "ready",
  selectedQuestionId = "",
  recommendedKeywords = [],
  draftRecording = false,
  libraryLimit = 10, libTopicFilter = "", scriptsLoadError = "",
}) {
  const safeTopics = Array.isArray(topicOptions) && topicOptions.length > 0
    ? topicOptions
    : [{ id: "home", labelKo: "집 · 거주지", fromDrill: false }];
  const activeRole = state.draft.questionRole || "description";
  const roleOptions = buildStep2RoleOptions(Boolean(prefillContext?.promptEn), activeRole);
  const visibleQuestions = Array.isArray(questionPicker?.visible) ? questionPicker.visible : [];
  const activeKeywordsLower = new Set(
    (state.draft.keywords || []).map((k) => String(k).trim().toLowerCase()).filter(Boolean)
  );
  const remainCount = Math.max(0, Number(questionPicker?.totalCount || 0) - visibleQuestions.length);
  const filterPool = Array.isArray(scopedScripts) ? scopedScripts : scripts;
  const countLabel = visibleScripts.length === scripts.length ? `${Number(scripts.length)}` : `${Number(visibleScripts.length)} / 전체 ${Number(scripts.length)}`;

  return `
    <div class="v4-grid">
      <section class="v4-card">
        <div class="row-wrap">
          <h2>내 스크립트 (${countLabel})</h2>
          <button type="button" id="v4BedtimeFilterBtn" class="btn ${bedtimeOnly ? "btn-warn" : ""}">취침 전 3분</button>
          <button type="button" id="v4OpenFsrsLibBtn" class="btn">내 표현장 (${Number(personalCards.length)})</button>
        </div>
        ${
          scripts.length > 0
            ? `<div class="row-wrap mt-6" id="v5LibScopeTabs">
                <button type="button" class="btn small-btn ${libScope === "survey" ? "btn-primary" : ""}" data-lib-scope="survey">내 서베이 (${Number(surveyScriptsCount)})</button>
                ${extraScriptsCount > 0 ? `<button type="button" class="btn small-btn ${libScope === "extra" ? "btn-primary" : ""}" data-lib-scope="extra">돌발 · 롤플레이 (${Number(extraScriptsCount)})</button>` : ""}
                <button type="button" class="btn small-btn ${libScope === "all" ? "btn-primary" : ""}" data-lib-scope="all">전체 (${Number(scripts.length)})</button>
              </div>
              <div class="field-row">
                <select id="v4LibTopicFilter" aria-label="저장된 스크립트 주제 필터">
                  <option value="" ${libTopicFilter === "" ? "selected" : ""}>${libScope === "survey" ? "내 서베이 전체" : libScope === "extra" ? "돌발 · 롤플레이 전체" : "전체 주제"} (${Number(filterPool.length)})</option>
                  ${Array.from(new Set(filterPool.map((s) => s.topic_id).filter(Boolean)))
                    .map(
                      (tid) =>
                        `<option value="${escapeHtml(tid)}" ${libTopicFilter === tid ? "selected" : ""}>${escapeHtml(formatTopicLabelKo(tid))}</option>`
                    )
                    .join("")}
                </select>
              </div>`
            : ""
        }
        <div id="v4ScriptList">
          ${scriptsLoadError ? `<p class="muted"><strong>연결 오류:</strong> 서버에서 스크립트를 불러오지 못했습니다 (${escapeHtml(scriptsLoadError)}). 설정에서 서버 연결을 확인해 주세요.</p>` : ""}
          ${
            visibleScripts.length === 0
              ? `<p class="muted">${
                  scriptsLoadError
                    ? "서버 연결을 확인한 뒤 화면을 다시 열어 시도해 주세요."
                    : scripts.length === 0
                      ? "저장된 스크립트가 없습니다. 아래에서 질문을 골라 첫 스크립트를 만들어 보세요."
                      : bedtimeOnly
                        ? "취침 전 3분 복습 대상이 모두 완료되었습니다. '취침 전 3분' 버튼을 다시 눌러 전체를 확인하세요."
                        : "선택한 주제의 스크립트가 아직 없습니다."
                }</p>`
              : visibleScripts
                  .slice(0, libraryLimit)
                  .map(
                    (s) => `<div class="v4-card" data-open-script="${escapeHtml(s.script_id)}">
                      <div class="row-wrap">
                        <strong>${escapeHtml(s.title)}</strong>
                        <span class="badge badge-accent">${escapeHtml(s.target_grade || profileTargetGrade)}</span>
                        <span class="badge">${escapeHtml(formatTopicLabelKo(s.topic_id))}</span>
                        <span class="badge badge-good">${Number(s.schedule?.relearning_sessions_completed || 0)}/3</span>
                      </div>
                      <div class="muted">${escapeHtml(s.personal_anchor_cue || "")}</div>
                    </div>`
                  )
                  .join("")
          }
        </div>
        ${
          visibleScripts.length > libraryLimit
            ? `<div class="row-wrap"><button type="button" id="v4MoreScriptsBtn" class="btn">더 보기 (+${visibleScripts.length - libraryLimit})</button></div>`
            : ""
        }
      </section>

      <section class="v4-card">
        <div class="row-wrap">
          <h2>새 스크립트 만들기 (${escapeHtml(profileTargetGrade)})</h2>
          <button type="button" id="v4GoStep1Btn" class="btn">서베이 변경</button>
        </div>

        <div class="field-row">
          <label for="v4TopicSelect">1. 내 서베이 주제</label>
          <select id="v4TopicSelect">
            ${safeTopics
              .map(
                (t) => `<option value="${escapeHtml(t.id)}" ${state.draft.topicId === t.id ? "selected" : ""}>${escapeHtml(t.labelKo)}</option>`
              )
              .join("")}
          </select>
        </div>

        <div class="field-row">
          <label for="v4RoleSelect">2. 질문 유형</label>
          <select id="v4RoleSelect">
            ${roleOptions
              .map(([val, label]) => `<option value="${val}" ${activeRole === val ? "selected" : ""}>${escapeHtml(label)}</option>`)
              .join("")}
          </select>
        </div>

        <div id="v4QuestionPickList" class="q-pick-list" role="listbox" aria-label="주제별 질문 목록">
          ${
            visibleQuestions.length === 0
              ? `<p class="muted">${
                  drillsLoadState === "loading"
                    ? "질문을 불러오는 중입니다"
                    : drillsLoadState === "error"
                      ? "질문을 불러오지 못했습니다. 아래에 직접 대답을 적어 만들 수 있습니다"
                      : "등록된 예시 질문이 없습니다. 아래에 직접 대답을 적어 만들 수 있습니다"
                }</p>`
              : visibleQuestions
                  .map((q) => {
                    const isSel = q.question_id === selectedQuestionId;
                    const roleKey = mapDrillRoleToStudioRole(q.combo_role);
                    const badgeText = ROLE_BADGE_KO[roleKey] || "질문";
                    return `<div class="q-pick-card ${isSel ? "selected" : ""}" role="option" tabindex="0" aria-selected="${isSel ? "true" : "false"}" data-pick-question="${escapeHtml(q.question_id)}">
                      <div class="q-pick-head">
                        <span class="badge ${isSel ? "badge-accent" : ""}">${escapeHtml(badgeText)}${isSel ? " · 선택됨" : ""}</span>
                        <span class="q-listen-chip" tabindex="0" role="button" data-listen-q="${escapeHtml(q.question_id)}">질문 듣기</span>
                      </div>
                      <p class="q-pick-en">${escapeHtml(q.prompt_en)}</p>
                      ${q.prompt_hint_ko ? `<p class="q-pick-ko">${escapeHtml(q.prompt_hint_ko)}</p>` : ""}
                    </div>`;
                  })
                  .join("")
          }
        </div>
        ${
          questionPicker?.hasMore
            ? `<div class="row-wrap"><button type="button" id="v4MoreQuestionsBtn" class="btn">질문 더 보기 (+${remainCount})</button></div>`
            : ""
        }

        <div class="field-row">
          <label for="v4AnchorInput">3. 이 질문에 대한 내 대답 한 줄</label>
          <input type="text" id="v4AnchorInput" maxlength="120" placeholder="질문에 대한 내 실제 경험이나 핵심 대답을 한 줄로 적어보세요" value="${escapeHtml(state.draft.personalAnchorCue)}" />
        </div>

        ${
          recommendedKeywords.length > 0
            ? `<div class="field-row">
                 <label>추천 영어 키워드 (탭하여 3~5개 선택)</label>
                 <div id="v4DraftKwChips" class="chip-list">
                   ${recommendedKeywords
                     .map((kw) => {
                       const sel = activeKeywordsLower.has(kw.toLowerCase());
                       return `<span class="chip-token ${sel ? "selected" : ""}" data-kw-chip="${escapeHtml(kw)}">${escapeHtml(kw)}</span>`;
                     })
                     .join("")}
                 </div>
               </div>`
            : ""
        }

        <div class="field-row">
          <label for="v4KeywordsInput">핵심 영어 키워드 (3~5개, 쉼표 구분)</label>
          <input type="text" id="v4KeywordsInput" placeholder="위 추천 칩을 탭하거나 영어로 직접 입력" value="${escapeHtml(state.draft.keywords.join(", "))}" />
        </div>

        <div class="field-row">
          <label for="v4NoteInput">직접 말한 답변 · 추가 메모 (선택)</label>
          <input type="text" id="v4NoteInput" maxlength="400" placeholder="말로 대답하거나 덧붙일 내용을 적어보세요" value="${escapeHtml(state.draft.customNote)}" />
        </div>

        <div class="row-wrap">
          <button type="button" id="v4VoiceDraftBtn" class="btn ${draftRecording ? "btn-crit" : "btn-warn"}">${draftRecording ? "답변 녹음 종료" : "말로 대답 넣기"}</button>
          <button type="button" id="v4GenerateScriptBtn" class="btn btn-primary">스크립트 만들기</button>
          <button type="button" id="v4QuickQ1Btn" class="btn">Q1 자기소개 (워밍업)</button>
        </div>
      </section>
    </div>
  `;
}

export function bindStep2DraftEvents(mountEl, hooks) {
  const {
    questionPicker, selectedQuestionId, getMode, onGoStep1, onTopicChange, onRoleChange,
    onMoreQuestions, onSelectQuestion, onKeywordsChange, onToggleVoiceDraft,
    onToggleBedtime, onLibScopeChange, onLibTopicFilterChange, onMoreScripts, onOpenFsrs, onOpenScriptById, onQuickQ1, onGenerateScript,
  } = hooks;

  mountEl.querySelector("#v4GoStep1Btn")?.addEventListener("click", onGoStep1);
  mountEl.querySelector("#v4TopicSelect")?.addEventListener("change", (ev) => onTopicChange(ev.target.value));
  mountEl.querySelector("#v4RoleSelect")?.addEventListener("change", (ev) => onRoleChange(ev.target.value));
  mountEl.querySelector("#v4MoreQuestionsBtn")?.addEventListener("click", onMoreQuestions);
  mountEl.querySelector("#v4QuestionPickList")?.addEventListener("click", (ev) => {
    const listenEl = ev.target.closest("[data-listen-q]");
    if (listenEl) {
      ev.stopPropagation();
      if (getMode() === "SILENT") { showToast("무음 모드에서는 질문을 재생하지 않습니다.", "warn"); return; }
      const q = (questionPicker?.visible || []).find((item) => item.question_id === listenEl.dataset.listenQ);
      if (q?.prompt_en) speakEnglishText(q.prompt_en, 1.0);
      return;
    }
    const card = ev.target.closest("[data-pick-question]");
    if (card) onSelectQuestion(card.dataset.pickQuestion);
  });
  mountEl.querySelector("#v4DraftKwChips")?.addEventListener("click", (ev) => {
    const chip = ev.target.closest("[data-kw-chip]");
    if (!chip) return;
    const rawVal = mountEl.querySelector("#v4KeywordsInput")?.value ?? "";
    const current = rawVal.split(",").map((s) => s.trim()).filter(Boolean);
    const nextKws = toggleKeywordInList(current, chip.dataset.kwChip, 5);
    if (nextKws.length === current.length && current.length >= 5) {
      showToast("핵심 키워드는 최대 5개까지 선택할 수 있습니다.", "warn");
      return;
    }
    onKeywordsChange(nextKws);
  });
  mountEl.querySelector("#v4VoiceDraftBtn")?.addEventListener("click", onToggleVoiceDraft);
  mountEl.querySelector("#v4BedtimeFilterBtn")?.addEventListener("click", onToggleBedtime);
  mountEl.querySelectorAll("#v5LibScopeTabs [data-lib-scope]").forEach((b) => b.addEventListener("click", () => onLibScopeChange?.(b.dataset.libScope)));
  mountEl.querySelector("#v4LibTopicFilter")?.addEventListener("change", (ev) => onLibTopicFilterChange?.(ev.target.value));
  mountEl.querySelector("#v4MoreScriptsBtn")?.addEventListener("click", () => onMoreScripts?.());
  mountEl.querySelector("#v4OpenFsrsLibBtn")?.addEventListener("click", onOpenFsrs);
  mountEl.querySelector("#v4ScriptList")?.addEventListener("click", (ev) => {
    const card = ev.target.closest("[data-open-script]");
    if (card) onOpenScriptById(card.dataset.openScript);
  });
  mountEl.querySelector("#v4QuickQ1Btn")?.addEventListener("click", onQuickQ1);
  mountEl.querySelector("#v4GenerateScriptBtn")?.addEventListener("click", () => {
    const topicId = mountEl.querySelector("#v4TopicSelect")?.value || "home";
    const role = mountEl.querySelector("#v4RoleSelect")?.value || "description";
    const note = (mountEl.querySelector("#v4NoteInput")?.value || "").trim();
    const anchor = (mountEl.querySelector("#v4AnchorInput")?.value || "").trim() || note.slice(0, 120);
    let kws = (mountEl.querySelector("#v4KeywordsInput")?.value || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (kws.length < 3) {
      const chips = Array.from(mountEl.querySelectorAll("#v4DraftKwChips [data-kw-chip]")).map((el) => el.dataset.kwChip).filter(Boolean);
      const lower = new Set(kws.map((k) => k.toLowerCase()));
      for (const c of chips) {
        if (kws.length >= 3) break;
        if (!lower.has(c.toLowerCase())) {
          kws.push(c);
          lower.add(c.toLowerCase());
        }
      }
    }
    if (kws.length > 5) kws = kws.slice(0, 5);
    if (!anchor || kws.length < 3) {
      showToast("내 대답 한 줄을 적어주세요 (키워드는 추천 칩에서 자동 보완됩니다).", "warn");
      return;
    }
    const activeQ = (questionPicker?.visible || []).find((q) => q.question_id === selectedQuestionId) || (questionPicker?.visible || [])[0] || null;
    onGenerateScript({
      topicId, role, anchor, kws, note,
      promptEn: activeQ?.prompt_en || "",
      comboRole: activeQ?.combo_role || "",
    });
  });
}

export async function createQuickQ1Script(profileId, targetGrade) {
  const q1 = Q1_SELF_INTRO_TEMPLATE;
  return apiJson(`/api/v1/profile/${profileId}/scripts`, {
    method: "POST",
    body: JSON.stringify({
      title: q1.title, topic_id: q1.topicId, question_role: q1.questionRole, target_grade: targetGrade,
      personal_anchor_cue: q1.personalAnchorCue, keywords: q1.keywords, natural_script_en: q1.naturalScriptEn, origin: "manual",
    }),
  }, profileId);
}

export async function previewAndSaveScript(profileId, targetGrade, { topicId, role, anchor, kws, note, promptEn = "", comboRole = "" }) {
  const isStandalone = (isStaticHostedOrigin() && !getApiBaseUrl()) || isOfflineFallbackActive();
  let byokDraft = null;
  if (isStandalone && isByokActive()) {
    byokDraft = await generateByokScript({ topicId, role, targetGrade, anchor, keywords: kws, promptEn, note });
  }
  const preview = await apiJson(`/api/v1/profile/${profileId}/scripts/preview`, {
    method: "POST",
    body: JSON.stringify({
      topic_id: topicId, question_role: role, combo_role: comboRole, target_grade: targetGrade,
      personal_anchor_cue: anchor, keywords: kws, custom_note: note, prompt_en: promptEn,
    }),
  }, profileId);
  if (preview.blocked_korean_input) {
    const chips = (preview.suggested_chips || []).map((c) => c.en).slice(0, 4).join(", ");
    showToast(`${preview.message_ko} 추천: ${chips}`, "warn", 6000);
    return null;
  }
  const naturalScriptEn = byokDraft?.natural_script_en || preview.natural_script_en;
  const delivery = preview.delivery
    ? {
        ...preview.delivery,
        source_prompt_en: promptEn || preview.delivery.source_prompt_en || "",
      }
    : null;
  return apiJson(`/api/v1/profile/${profileId}/scripts`, {
    method: "POST",
    body: JSON.stringify({
      title: (byokDraft?.title || anchor).slice(0, 48), topic_id: topicId, question_role: role, target_grade: preview.target_grade || targetGrade,
      personal_anchor_cue: anchor, keywords: kws, reusable_topics: Array.isArray(preview.reusable_topics) ? preview.reusable_topics : [],
      main_point_en: preview.main_point_en || "",
      natural_script_en: naturalScriptEn, origin: byokDraft ? "ai" : (preview.origin || "manual"), rag: preview.rag || null, delivery,
    }),
  }, profileId);
}

let activeDraftRecognition = null;
let activeNativeSpeechCleanup = null;

export function stopDraftSpeechRecognition() {
  if (typeof activeNativeSpeechCleanup === "function") {
    try { activeNativeSpeechCleanup(); } catch { /* ignore */ }
    activeNativeSpeechCleanup = null;
  }
  const rec = activeDraftRecognition;
  activeDraftRecognition = null;
  if (rec) {
    rec.onresult = rec.onerror = rec.onend = null;
    try { rec.abort(); } catch { /* ignore */ }
  }
}

export async function toggleDraftVoiceRecording(ctx) {
  const { getMode, isCurrent, getDraftRecording, setDraftRecording, nextGen, getGen, onSpoken, render } = ctx;
  if (getMode() === "SILENT") { showToast("무음 모드에서는 마이크를 사용하지 않습니다.", "warn"); return; }

  // Path A: Android Native RecognizerIntent Bridge (APK 460+ — works reliably inside Android WebView!)
  if (typeof window !== "undefined" && typeof window.BrainSpeakNative?.startNativeSpeechInput === "function") {
    if (getDraftRecording()) {
      stopDraftSpeechRecognition();
      setDraftRecording(false);
      render();
      return;
    }
    stopActiveSpeech();
    stopDraftSpeechRecognition();
    const myGen = nextGen();
    let timer = null;
    const onNativeResult = (ev) => {
      cleanupNative();
      setDraftRecording(false);
      if (!isCurrent() || myGen !== getGen()) return;
      const spoken = String(ev?.detail?.transcript || "").trim();
      if (ev?.detail?.ok && spoken) {
        onSpoken(spoken);
        showToast("말한 답변이 입력되었습니다.", "good");
      } else {
        showToast("음성 입력이 취소되었거나 인식되지 않았습니다.", "warn");
      }
      render();
    };
    const cleanupNative = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      window.removeEventListener("brainspeak:native-speech-result", onNativeResult);
      if (activeNativeSpeechCleanup === cleanupNative) activeNativeSpeechCleanup = null;
    };
    activeNativeSpeechCleanup = cleanupNative;
    window.addEventListener("brainspeak:native-speech-result", onNativeResult);
    timer = setTimeout(() => {
      cleanupNative();
      setDraftRecording(false);
      if (isCurrent() && myGen === getGen()) render();
    }, 35000);
    setDraftRecording(true);
    render();
    const started = Boolean(window.BrainSpeakNative.startNativeSpeechInput("ko-KR"));
    if (!started) { cleanupNative(); setDraftRecording(false); render(); showToast("이 기기에 음성 인식 서비스가 설치되어 있지 않습니다.", "warn"); }
    return;
  }

  const SpeechRec = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
  if (!SpeechRec) { showToast("이 기기에서는 브라우저 음성 받아쓰기를 지원하지 않습니다.", "warn"); return; }
  if (getDraftRecording()) {
    setDraftRecording(false);
    const rec = activeDraftRecognition;
    if (rec) { try { rec.stop(); } catch { stopDraftSpeechRecognition(); } }
    render();
    return;
  }
  stopActiveSpeech();
  stopDraftSpeechRecognition();
  const myGen = nextGen();
  let collected = "";
  try {
    const rec = new SpeechRec();
    rec.lang = "ko-KR"; rec.continuous = true; rec.interimResults = false;
    activeDraftRecognition = rec; setDraftRecording(true); render();
    rec.onresult = (ev) => {
      for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
        if (ev.results[i]?.isFinal && ev.results[i][0]?.transcript) {
          collected = `${collected} ${ev.results[i][0].transcript}`.trim();
        }
      }
    };
    rec.onerror = () => {
      rec.onend = null;
      if (activeDraftRecognition === rec) activeDraftRecognition = null;
      setDraftRecording(false);
      if (isCurrent() && myGen === getGen()) { render(); showToast("음성 인식에 실패했습니다. 다시 시도하거나 직접 입력해 주세요.", "warn"); }
    };
    rec.onend = () => {
      if (activeDraftRecognition === rec) activeDraftRecognition = null;
      setDraftRecording(false);
      if (!isCurrent() || myGen !== getGen()) return;
      if (collected) { onSpoken(collected); showToast("말한 답변이 입력되었습니다.", "good"); }
      else showToast("인식된 음성이 없습니다. 다시 말하거나 직접 입력해 주세요.", "warn");
      render();
    };
    rec.start();
  } catch (err) {
    stopDraftSpeechRecognition();
    setDraftRecording(false);
    if (isCurrent() && myGen === getGen()) { render(); showToast(`음성 인식 시작 실패: ${err.message}`, "crit"); }
  }
}
