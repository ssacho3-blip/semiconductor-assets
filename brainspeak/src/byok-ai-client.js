/**
 * On-Device BYOK (Bring Your Own Key) AI Client for BrainSpeak Customer Edition.
 *
 * Security & Privacy Invariants:
 * - Zero relay server: requests go directly from the user's device ONLY to strict HTTPS allowlisted endpoints
 *   (api.openai.com or generativelanguage.googleapis.com).
 * - API key is stored ONLY in on-device localStorage and can be wiped in 1 tap.
 * - Fail-safe fallback: returns null on any network/auth/format error so offline 50-story & rule-based engines
 *   keep working seamlessly with zero UX breakage.
 */

const BYOK_STORAGE_KEY = "brainspeak_byok_config_v1";

export const BYOK_PROVIDERS = Object.freeze({
  none: { id: "none", labelKo: "사용 안 함 (100% 오프라인 무료)", models: [] },
  openai: {
    id: "openai",
    labelKo: "OpenAI (ChatGPT API)",
    models: ["gpt-4o-mini", "gpt-4.1-mini"],
  },
  gemini: {
    id: "gemini",
    labelKo: "Google Gemini API",
    models: ["gemini-2.5-flash", "gemini-2.5-flash-lite"],
  },
});

export function getByokConfig() {
  if (typeof window === "undefined") return { provider: "none", apiKey: "", model: "" };
  try {
    const raw = window.localStorage.getItem(BYOK_STORAGE_KEY);
    if (!raw) return { provider: "none", apiKey: "", model: "" };
    const parsed = JSON.parse(raw);
    const provider = parsed?.provider === "openai" || parsed?.provider === "gemini" ? parsed.provider : "none";
    const apiKey = String(parsed?.apiKey || "").trim();
    const spec = BYOK_PROVIDERS[provider];
    const model = spec.models.includes(parsed?.model) ? parsed.model : spec.models[0] || "";
    return { provider, apiKey, model };
  } catch {
    return { provider: "none", apiKey: "", model: "" };
  }
}

export function saveByokConfig({ provider, apiKey, model }) {
  const cleanProvider = provider === "openai" || provider === "gemini" ? provider : "none";
  const cleanKey = String(apiKey || "").trim();
  const spec = BYOK_PROVIDERS[cleanProvider];
  const cleanModel = spec.models.includes(model) ? model : spec.models[0] || "";
  const cfg = cleanProvider === "none" || !cleanKey
    ? { provider: "none", apiKey: "", model: "" }
    : { provider: cleanProvider, apiKey: cleanKey, model: cleanModel };
  if (typeof window !== "undefined") {
    try {
      if (cfg.provider === "none") window.localStorage.removeItem(BYOK_STORAGE_KEY);
      else window.localStorage.setItem(BYOK_STORAGE_KEY, JSON.stringify(cfg));
    } catch { /* ignore storage errors */ }
  }
  return cfg;
}

export function clearByokConfig() {
  return saveByokConfig({ provider: "none", apiKey: "", model: "" });
}

export function isByokActive() {
  const cfg = getByokConfig();
  return (cfg.provider === "openai" || cfg.provider === "gemini") && cfg.apiKey.length >= 10;
}

function extractJsonObject(rawText) {
  const txt = String(rawText || "").trim();
  if (!txt) return null;
  const fenced = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : txt;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function redactApiKey(msg, apiKey) {
  const text = String(msg || "연결 실패");
  if (!apiKey) return text;
  return text.split(apiKey).join("[MASKED]");
}

async function callByokCompletion(systemPrompt, userPrompt, maxTokens = 450, timeoutMs = 15000) {
  const cfg = getByokConfig();
  if (cfg.provider === "none" || !cfg.apiKey) return null;
  const spec = BYOK_PROVIDERS[cfg.provider];
  if (!spec || !spec.models.includes(cfg.model)) return null;
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    if (cfg.provider === "openai") {
      const resp = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify({
          model: cfg.model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          temperature: 0.4,
          max_tokens: maxTokens,
        }),
        signal: ctrl?.signal,
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      const choice = data?.choices?.[0];
      if (!choice || (choice.finish_reason && choice.finish_reason !== "stop")) return null;
      return String(choice?.message?.content || "").trim();
    }

    if (cfg.provider === "gemini") {
      const safeModel = encodeURIComponent(cfg.model);
      const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${safeModel}:generateContent`, {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": cfg.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: { temperature: 0.4, maxOutputTokens: maxTokens },
        }),
        signal: ctrl?.signal,
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      const cand = data?.candidates?.[0];
      if (!cand || (cand.finishReason && cand.finishReason !== "STOP")) return null;
      const parts = cand?.content?.parts || [];
      return parts.map((p) => String(p?.text || "")).join("").trim();
    }
    return null;
  } catch (err) {
    throw new Error(redactApiKey(err?.message || "연결 실패", cfg.apiKey));
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function testByokConnection() {
  const cfg = getByokConfig();
  if (cfg.provider === "none" || !cfg.apiKey) {
    return { ok: false, error: "API 키가 입력되지 않았습니다." };
  }
  const t0 = Date.now();
  try {
    const out = await callByokCompletion(
      "Reply strictly with JSON: {\"ok\": true}",
      "Ping",
      32,
      10000,
    );
    const parsed = extractJsonObject(out);
    if (parsed && parsed.ok === true) {
      return { ok: true, provider: cfg.provider, model: cfg.model, latencyMs: Date.now() - t0 };
    }
    return { ok: false, error: "AI 응답 형식을 확인할 수 없습니다." };
  } catch (err) {
    return { ok: false, error: err?.message || "연결 실패" };
  }
}

export async function generateByokScript({ topicId, role, targetGrade, anchor, keywords, promptEn, note }) {
  if (!isByokActive()) return null;
  try {
    const sys =
      "You are an OPIc speaking script writer. Reply ONLY with compact JSON: " +
      '{"natural_script_en": "natural spoken English script (75-130 words, conversational, no markdown)", "title": "short Korean title"}.';
    const usr =
      `Target Grade: ${targetGrade || "IH"}\nTopic: ${topicId}\nRole: ${role}\n` +
      `Question: ${String(promptEn || "").slice(0, 260)}\n` +
      `Learner's 1-line personal answer: ${String(anchor || "").slice(0, 180)}\n` +
      `Extra note: ${String(note || "").slice(0, 300)}\n` +
      `Must include English keywords naturally: ${(keywords || []).slice(0, 5).join(", ")}`;
    const raw = await callByokCompletion(sys, usr, 420, 16000);
    const parsed = extractJsonObject(raw);
    const scriptEn = String(parsed?.natural_script_en || "").trim();
    if (scriptEn.length < 40) return null;
    return {
      natural_script_en: scriptEn,
      title: String(parsed?.title || anchor || "").trim().slice(0, 80),
      source: "BYOK_AI",
    };
  } catch {
    return null;
  }
}

export async function generateByokDrillCoach({ promptEn, transcript, topicId, missedKeywords }) {
  if (!isByokActive() || !String(transcript || "").trim()) return null;
  try {
    const sys =
      "You are an OPIc speaking coach. Reply ONLY with compact JSON: " +
      '{"tip_ko": "1 concise Korean sentence on grammar/tense/naturalness", ' +
      '"suggested_expression": {"expression": "natural English phrase", "meaning_ko": "Korean meaning", "example_en": "short natural example"}}.';
    const usr =
      `Topic: ${topicId}\nQuestion: ${String(promptEn || "").slice(0, 240)}\n` +
      `User transcript: ${String(transcript || "").slice(0, 700)}\n` +
      `Missed keywords: ${(missedKeywords || []).slice(0, 4).join(", ")}`;
    const raw = await callByokCompletion(sys, usr, 240, 12000);
    const parsed = extractJsonObject(raw);
    if (!parsed || !String(parsed.tip_ko || "").trim()) return null;
    return {
      tip_ko: String(parsed.tip_ko).trim().slice(0, 240),
      suggested_expression:
        parsed.suggested_expression && parsed.suggested_expression.expression
          ? parsed.suggested_expression
          : null,
      scoring_mode: "BYOK_AI",
    };
  } catch {
    return null;
  }
}
