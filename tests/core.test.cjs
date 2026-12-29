const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const core = require("../js/core.js");

const root = path.join(__dirname, "..");
const dataSource = fs.readFileSync(path.join(root, "data", "questions.js"), "utf8");
const sandbox = { window: {} };
vm.runInNewContext(dataSource, sandbox);
const data = sandbox.window.EXAM_DATA;

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

test("dane zawierają pełny, oczekiwany zbiór pytań", () => {
  assert.equal(data.meta.title, "Pytania i odpowiedzi na obronę inżynierską");
  assert.equal(data.meta.language, "pl");
  assert.equal(data.questions.length, 411);
  assert.equal(data.subjects.length, 34);
  assert.equal(data.parts.length, 3);
  assert.equal(JSON.stringify(data.meta.starCounts), JSON.stringify({ "0": 140, "1": 198, "2": 73 }));
  assert.equal(new Set(data.questions.map((q) => q.id)).size, 411);
  assert.equal(new Set(data.questions.map((q) => q.summary)).size, 411);
  assert.ok(data.questions.every((q) => q.blocks.length > 0));
  assert.ok(data.questions.every((q) => q.answerText.trim().length > 0));
  assert.equal(data.parts.map((part) => part.id).join(","), "A,B,C");
});

test("filtry zawężają zbiór pytań", () => {
  assert.equal(core.filterQuestions(data.questions, { partId: "A" }).length, 276);
  assert.equal(core.filterQuestions(data.questions, { partId: "B" }).length, 118);
  assert.equal(core.filterQuestions(data.questions, { partId: "C" }).length, 17);
  assert.equal(
    core.filterQuestions(data.questions, { priority: "starred" }).length,
    271
  );
  assert.equal(
    core.filterQuestions(data.questions, { priority: "double" }).length,
    73
  );

  const subject = data.subjects.find((item) => item.name === "Flutter");
  assert.equal(
    core.filterQuestions(data.questions, { subjectId: subject.id }).length,
    2
  );
});

test("wyszukiwanie pomija wielkość liter i polskie znaki", () => {
  const target = data.questions.find((q) => q.prompt.includes("Złożoność"));
  assert.ok(target);
  const results = core.filterQuestions(data.questions, {
    query: "zlozonosc",
  });
  assert.ok(results.some((q) => q.id === target.id));

  const codeResults = core.filterQuestions(data.questions, { query: "printf" });
  assert.ok(codeResults.length > 0);
  assert.ok(codeResults.every((q) => core.foldText(q.answerText).includes("printf") || core.foldText(q.prompt).includes("printf")));

  const multiWord = core.filterQuestions(data.questions, {
    query: "system operacyjny",
  });
  assert.ok(multiWord.length > 0);
  assert.ok(multiWord.every((q) => {
    const text = core.foldText(q.prompt + " " + q.answerText);
    return text.includes("system") && text.includes("operacyjny");
  }));

  assert.equal(
    core.filterQuestions(data.questions, { query: "nieistniejace-slowo-xyz" }).length,
    0
  );
});

test("sesja losuje, ogranicza i nie powtarza pytań", () => {
  const pool = data.questions.slice(0, 30);
  const first = core.createSession(pool, 10, seededRandom(42));
  const second = core.createSession(pool, 10, seededRandom(42));
  assert.deepEqual(first, second);
  assert.equal(first.length, 10);
  assert.equal(new Set(first).size, 10);
  assert.ok(first.every((id) => pool.some((q) => q.id === id)));

  const capped = core.createSession(pool, 100, seededRandom(7));
  assert.equal(capped.length, 30);
  assert.equal(new Set(capped).size, 30);

  const all = core.createSession(pool, "all", seededRandom(9));
  assert.equal(all.length, 30);
  assert.equal(new Set(all).size, 30);
});

test("każde pytanie ma cztery unikalne opcje quizu z poprawną odpowiedzią", () => {
  for (const question of data.questions) {
    const options = core.buildQuizOptions(
      question,
      data.questions,
      seededRandom(question.number)
    );
    assert.equal(options.length, 4, `Pytanie ${question.number}`);
    assert.equal(
      new Set(options.map((option) => option.text)).size,
      4,
      `Pytanie ${question.number}`
    );
    assert.equal(
      options.filter((option) => option.correct).length,
      1,
      `Pytanie ${question.number}`
    );
    assert.equal(
      options.find((option) => option.correct).text,
      question.summary,
      `Pytanie ${question.number}`
    );
  }
});

test("quiz dobiera dystraktory z całego zbioru, gdy przedmiot jest mały", () => {
  const base = { stars: 0, prompt: "Pytanie", answerText: "" };
  const questions = [
    { ...base, id: "q1", partId: "A", subjectId: "s1", summary: "Poprawna odpowiedź" },
    { ...base, id: "q2", partId: "A", subjectId: "s2", summary: "Dystraktor jeden" },
    { ...base, id: "q3", partId: "A", subjectId: "s3", summary: "Dystraktor dwa" },
    { ...base, id: "q4", partId: "B", subjectId: "s4", summary: "Dystraktor trzy" },
  ];
  const options = core.buildQuizOptions(questions[0], questions, seededRandom(1));
  assert.equal(options.length, 4);
  assert.equal(new Set(options.map((option) => option.text)).size, 4);
  assert.ok(options.some((option) => option.correct));
});

test("statusy i liczniki postępu działają spójnie", () => {
  const questions = data.questions.slice(0, 3);
  let statuses = {};
  statuses = core.setStatus(statuses, questions[0].id, "known");
  statuses = core.setStatus(statuses, questions[1].id, "review");
  statuses = core.setStatus(statuses, questions[2].id, "unknown-value");
  assert.deepEqual(core.getProgress(questions, statuses), {
    known: 1,
    review: 1,
    fresh: 1,
    total: 3,
    percent: 33,
  });

  assert.equal(
    core.filterQuestions(questions, { status: "review" }, statuses).length,
    1
  );
  assert.equal(
    core.filterQuestions(questions, { status: "new" }, statuses).length,
    1
  );
});

test("zapis i odczyt postępu radzą sobie z uszkodzonymi danymi", () => {
  const validIds = new Set(["a", "b", "c"]);
  const serialized = core.serializeProgress({ a: "known", b: "review" });
  const parsed = core.parseProgress(serialized, validIds);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.statuses, { a: "known", b: "review" });

  const filtered = core.parseProgress(
    JSON.stringify({
      version: 1,
      statuses: { a: "known", removed: "review", b: "invalid" },
    }),
    validIds
  );
  assert.equal(filtered.ok, true);
  assert.deepEqual(filtered.statuses, { a: "known" });

  assert.equal(core.parseProgress("{", validIds).ok, false);
  assert.equal(core.parseProgress(null, validIds).empty, true);
  assert.equal(
    core.parseProgress(JSON.stringify({ version: 99, statuses: {} }), validIds).ok,
    false
  );
});

test("polskie formy liczby mnogiej", () => {
  const forms = ["pytanie", "pytania", "pytań"];
  assert.equal(core.plural(1, ...forms), "pytanie");
  assert.equal(core.plural(2, ...forms), "pytania");
  assert.equal(core.plural(4, ...forms), "pytania");
  assert.equal(core.plural(5, ...forms), "pytań");
  assert.equal(core.plural(12, ...forms), "pytań");
  assert.equal(core.plural(22, ...forms), "pytania");
  assert.equal(core.plural(0, ...forms), "pytań");
});
