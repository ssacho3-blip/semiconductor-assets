/* BrainDeck V2.4 — Pure 7-Day Learning Analytics & Weak-Card Focus ViewModel (<= 450 LOC).
 * Strictly pure JS (ZERO DOM / storage / network I/O, ZERO Fabricated Status).
 */
(function (root) {
  "use strict";

  const DAY_MS = 24 * 60 * 60 * 1000;
  const HOUR_MS = 60 * 60 * 1000;
  const DEFAULT_TZ_OFFSET_MIN = 9 * 60; // KST default when caller omits tzOffsetMin
  const DEFAULT_ROLLOVER_HOUR = 4; // Unified 04:00 study-day boundary with FSRS scheduler

  function _localDayIndex(epochMs, tzOffsetMin, rolloverHour) {
    const offset = Number.isFinite(tzOffsetMin) ? tzOffsetMin : DEFAULT_TZ_OFFSET_MIN;
    const rollHr = Number.isFinite(rolloverHour) ? rolloverHour : DEFAULT_ROLLOVER_HOUR;
    return Math.floor((epochMs + offset * 60 * 1000 - rollHr * HOUR_MS) / DAY_MS);
  }

  function _formatShortMonthDay(dayIndex) {
    const d = new Date(dayIndex * DAY_MS);
    const m = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    return m + "/" + day;
  }

  function computeSevenDayAnalytics(reviewHistory, nowMs, tzOffsetMin) {
    const history = Array.isArray(reviewHistory) ? reviewHistory : [];
    const safeNow = typeof nowMs === "number" && Number.isFinite(nowMs) && nowMs > 0 ? nowMs : 0;
    const todayIdx = safeNow > 0 ? _localDayIndex(safeNow, tzOffsetMin) : 0;
    const countByDay = new Map();
    const goodByDay = new Map();

    for (let i = 0; i < history.length; i += 1) {
      const item = history[i];
      if (!item || typeof item !== "object") continue;
      const ts = Number(item.ts);
      if (!Number.isFinite(ts) || ts <= 0) continue;
      if (safeNow > 0 && ts > safeNow + DAY_MS) continue;
      const dIdx = _localDayIndex(ts, tzOffsetMin);
      countByDay.set(dIdx, (countByDay.get(dIdx) || 0) + 1);
      if (Number(item.rating) >= 3) {
        goodByDay.set(dIdx, (goodByDay.get(dIdx) || 0) + 1);
      }
    }

    const dailyBars = [];
    let last7DaysTotal = 0;
    let last7DaysGood = 0;
    let maxDaily = 0;

    for (let offset = 6; offset >= 0; offset -= 1) {
      const dIdx = todayIdx - offset;
      const count = countByDay.get(dIdx) || 0;
      const good = goodByDay.get(dIdx) || 0;
      last7DaysTotal += count;
      last7DaysGood += good;
      if (count > maxDaily) maxDaily = count;
      dailyBars.push({
        dayIndex: dIdx,
        label: offset === 0 ? "오늘" : _formatShortMonthDay(dIdx),
        count,
        good,
        isToday: offset === 0,
      });
    }

    for (let i = 0; i < dailyBars.length; i += 1) {
      dailyBars[i].pctOfMax = maxDaily > 0 ? Math.round((dailyBars[i].count / maxDaily) * 100) : 0;
    }

    // Strict consecutive streak ending today (or yesterday if today not studied yet)
    let streakDays = 0;
    if (todayIdx > 0) {
      let cursor = (countByDay.get(todayIdx) || 0) > 0 ? todayIdx : todayIdx - 1;
      while ((countByDay.get(cursor) || 0) > 0 && streakDays < 3650) {
        streakDays += 1;
        cursor -= 1;
      }
    }

    const last7DaysAccuracyPct = last7DaysTotal > 0
      ? Math.round((last7DaysGood / last7DaysTotal) * 100)
      : null;

    return {
      todayCount: countByDay.get(todayIdx) || 0,
      streakDays,
      last7DaysTotal,
      last7DaysGood,
      last7DaysAccuracyPct,
      dailyBars,
    };
  }

  function extractWeakCards(decks, reviewHistory, maxCards) {
    const deckList = Array.isArray(decks) ? decks : [];
    const history = Array.isArray(reviewHistory) ? reviewHistory : [];
    const limit = Number.isInteger(maxCards) && maxCards > 0 ? maxCards : 20;

    const againByGuid = new Map();
    const hardByGuid = new Map();
    for (let i = 0; i < history.length; i += 1) {
      const h = history[i];
      if (!h || typeof h.cardGuid !== "string" || !h.cardGuid) continue;
      const rating = Number(h.rating);
      if (rating === 1) againByGuid.set(h.cardGuid, (againByGuid.get(h.cardGuid) || 0) + 1);
      else if (rating === 2) hardByGuid.set(h.cardGuid, (hardByGuid.get(h.cardGuid) || 0) + 1);
    }

    const seenGuids = new Set();
    const candidates = [];

    for (let d = 0; d < deckList.length; d += 1) {
      const deck = deckList[d];
      if (!deck || deck.id === "weak_focus_deck" || !Array.isArray(deck.cards)) continue;
      for (let c = 0; c < deck.cards.length; c += 1) {
        const card = deck.cards[c];
        if (!card || typeof card.cardGuid !== "string" || !card.cardGuid) continue;
        if (seenGuids.has(card.cardGuid)) continue;
        const mem = card.memory && typeof card.memory === "object" ? card.memory : {};
        const lapses = Math.max(0, Number(mem.lapses) || 0);
        const againCount = againByGuid.get(card.cardGuid) || 0;
        const hardCount = hardByGuid.get(card.cardGuid) || 0;
        const difficulty = Number(mem.difficulty) || 0;

        if (lapses === 0 && againCount === 0 && hardCount === 0) continue;
        seenGuids.add(card.cardGuid);

        const weaknessScore = (lapses * 3) + (againCount * 2) + hardCount + (difficulty >= 7 ? 1 : 0);
        candidates.push({
          card,
          sourceDeckId: String(deck.id || ""),
          sourceDeckTitle: String(deck.title || deck.id || "덱"),
          lapses,
          againCount,
          hardCount,
          missCount: againCount + hardCount,
          weaknessScore,
        });
      }
    }

    candidates.sort((a, b) => {
      if (b.weaknessScore !== a.weaknessScore) return b.weaknessScore - a.weaknessScore;
      if (b.lapses !== a.lapses) return b.lapses - a.lapses;
      return String(a.card.cardGuid).localeCompare(String(b.card.cardGuid));
    });

    return candidates.slice(0, limit);
  }

  function buildWeakFocusDeck(weakItems) {
    const items = Array.isArray(weakItems) ? weakItems : [];
    if (items.length === 0) {
      return { ok: false, error_code: "E_NO_WEAK_CARDS" };
    }
    const cards = items.map((item) => {
      const c = item.card;
      return {
        cardGuid: c.cardGuid,
        front: c.front,
        back: c.back,
        hint: c.hint || "",
        choices: Array.isArray(c.choices) ? c.choices.slice() : undefined,
        correctChoice: c.correctChoice || c.back,
        flag: Number.isInteger(c.flag) ? c.flag : 0,
        memory: c.memory ? { ...c.memory } : { state: "new", stability: 0, difficulty: 0, reps: 0, lapses: 0 },
      };
    });
    return {
      ok: true,
      deck: {
        id: "weak_focus_deck",
        title: "약점 집중 복습 (" + cards.length + "장)",
        category: "약점 집중",
        source: "weak_focus",
        cards,
      },
    };
  }

  const api = {
    computeSevenDayAnalytics,
    extractWeakCards,
    buildWeakFocusDeck,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === "object") {
    root.BrainDeckV2StudyAnalyticsVM = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
