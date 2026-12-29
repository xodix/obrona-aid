(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.ExamCore = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const STORAGE_VERSION = 1;
  const STATUS_VALUES = new Set(["known", "review"]);

  function foldText(value) {
    return String(value ?? "")
      .toLocaleLowerCase("pl")
      .replace(/ł/g, "l")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  function normalizeQuery(value) {
    const folded = foldText(value).trim();
    return folded ? folded.split(/\s+/).filter(Boolean) : [];
  }

  function plural(count, one, few, many) {
    const n = Math.abs(Number(count));
    if (n === 1) {
      return one;
    }
    const last = n % 10;
    const lastTwo = n % 100;
    if (last >= 2 && last <= 4 && !(lastTwo >= 12 && lastTwo <= 14)) {
      return few;
    }
    return many;
  }

  function filterQuestions(questions, filters, statuses) {
    const options = filters || {};
    const states = statuses || {};
    const partId = options.partId || "all";
    const subjectId = options.subjectId || "all";
    const priority = options.priority || "all";
    const status = options.status || "all";
    const terms = normalizeQuery(options.query || "");

    return questions.filter((question) => {
      if (partId !== "all" && question.partId !== partId) {
        return false;
      }
      if (subjectId !== "all" && question.subjectId !== subjectId) {
        return false;
      }
      if (priority === "starred" && question.stars < 1) {
        return false;
      }
      if (priority === "double" && question.stars !== 2) {
        return false;
      }

      const state = states[question.id];
      if (status === "new" && state) {
        return false;
      }
      if (status === "review" && state !== "review") {
        return false;
      }
      if (status === "known" && state !== "known") {
        return false;
      }

      if (terms.length) {
        const haystack = foldText(question.prompt + " " + question.answerText);
        if (!terms.every((term) => haystack.includes(term))) {
          return false;
        }
      }

      return true;
    });
  }

  function shuffle(items, rng) {
    const random = rng || Math.random;
    const copy = Array.from(items);
    for (let index = copy.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(random() * (index + 1));
      [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
    }
    return copy;
  }

  function createSession(pool, size, rng) {
    const shuffled = shuffle(pool, rng);
    if (size === "all" || size == null) {
      return shuffled.map((question) => question.id);
    }
    const limit = Math.max(0, Number(size) || 0);
    return shuffled.slice(0, limit).map((question) => question.id);
  }

  function buildQuizOptions(question, questions, rng) {
    const usedIds = new Set([question.id]);
    const usedTexts = new Set([question.summary]);
    const distractors = [];

    function addFrom(pool) {
      const candidates = shuffle(pool, rng);
      for (const candidate of candidates) {
        if (distractors.length === 3) {
          return;
        }
        if (usedIds.has(candidate.id) || usedTexts.has(candidate.summary)) {
          continue;
        }
        usedIds.add(candidate.id);
        usedTexts.add(candidate.summary);
        distractors.push(candidate.summary);
      }
    }

    addFrom(
      questions.filter(
        (candidate) =>
          candidate.subjectId === question.subjectId && candidate.id !== question.id
      )
    );
    addFrom(
      questions.filter(
        (candidate) =>
          candidate.partId === question.partId &&
          candidate.subjectId !== question.subjectId
      )
    );
    if (distractors.length < 3) {
      addFrom(questions.filter((candidate) => candidate.id !== question.id));
    }

    const options = distractors.map((text) => ({ text, correct: false }));
    options.push({ text: question.summary, correct: true });
    return shuffle(options, rng);
  }

  function getProgress(questions, statuses) {
    let known = 0;
    let review = 0;

    for (const question of questions) {
      const status = statuses[question.id];
      if (status === "known") {
        known += 1;
      } else if (status === "review") {
        review += 1;
      }
    }

    const total = questions.length;
    return {
      known,
      review,
      fresh: total - known - review,
      total,
      percent: total ? Math.round((known / total) * 100) : 0,
    };
  }

  function setStatus(statuses, id, status) {
    const next = { ...statuses };
    if (STATUS_VALUES.has(status)) {
      next[id] = status;
    } else {
      delete next[id];
    }
    return next;
  }

  function parseProgress(raw, validIds) {
    const ids = validIds instanceof Set ? validIds : new Set(validIds || []);
    if (raw == null || raw === "") {
      return { statuses: {}, ok: true, empty: true };
    }

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      return { statuses: {}, ok: false, empty: false };
    }

    if (
      !parsed ||
      parsed.version !== STORAGE_VERSION ||
      !parsed.statuses ||
      typeof parsed.statuses !== "object" ||
      Array.isArray(parsed.statuses)
    ) {
      return { statuses: {}, ok: false, empty: false };
    }

    const statuses = {};
    for (const [id, status] of Object.entries(parsed.statuses)) {
      if (ids.has(id) && STATUS_VALUES.has(status)) {
        statuses[id] = status;
      }
    }
    return { statuses, ok: true, empty: false };
  }

  function serializeProgress(statuses) {
    return JSON.stringify({ version: STORAGE_VERSION, statuses: statuses || {} });
  }

  return {
    STORAGE_VERSION,
    foldText,
    normalizeQuery,
    plural,
    filterQuestions,
    shuffle,
    createSession,
    buildQuizOptions,
    getProgress,
    setStatus,
    parseProgress,
    serializeProgress,
  };
});
