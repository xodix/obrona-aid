(function () {
  "use strict";

  const core = window.ExamCore;
  const data = window.EXAM_DATA;
  const STORAGE_KEY = "obrona-inzynierska-progress-v1";

  const state = {
    questions: [],
    questionById: new Map(),
    subjectMap: new Map(),
    partMap: new Map(),
    statuses: {},
    activeTab: "fiszki",
    flashConfig: {
      partId: "all",
      subjectId: "all",
      priority: "all",
      status: "all",
      size: 10,
    },
    quizConfig: {
      partId: "all",
      subjectId: "all",
      priority: "all",
      status: "all",
      size: 10,
    },
    libraryConfig: {
      query: "",
      partId: "all",
      subjectId: "all",
      priority: "all",
      status: "all",
    },
    flash: null,
    quiz: null,
    libraryTimer: null,
    storageAvailable: true,
    storageWarning: "",
  };

  const els = {};

  function byId(id) {
    return document.getElementById(id);
  }

  function assignElements() {
    els.pageTitle = byId("page-title");
    els.pageSubtitle = byId("page-subtitle");
    els.loading = byId("app-loading");
    els.appError = byId("app-error");
    els.storageWarning = byId("storage-warning");
    els.appContent = byId("app-content");
    els.progressSummary = byId("progress-summary");
    els.statKnown = byId("stat-known");
    els.statReview = byId("stat-review");
    els.statFresh = byId("stat-fresh");
    els.progressTrack = byId("progress-track");
    els.progressFill = byId("progress-fill");
    els.tabbar = byId("tabbar");
    els.panelFiszki = byId("panel-fiszki");
    els.panelQuiz = byId("panel-quiz");
    els.panelPrzeglad = byId("panel-przeglad");
    els.helpDialog = byId("help-dialog");
    els.resetDialog = byId("reset-dialog");
    els.resetConfirm = byId("reset-confirm");
    els.openHelp = byId("open-help");
    els.openReset = byId("open-reset");
    els.announcer = byId("announcer");
  }

  function h(tag, props, ...children) {
    const element = document.createElement(tag);
    if (props) {
      for (const [key, value] of Object.entries(props)) {
        if (value === null || value === undefined || value === false) {
          continue;
        }
        if (key === "class") {
          element.className = value;
        } else if (key === "text") {
          element.textContent = value;
        } else if (key === "dataset") {
          Object.assign(element.dataset, value);
        } else if (key === "value") {
          element.value = value;
        } else if (key === "disabled") {
          element.disabled = Boolean(value);
        } else if (key === "hidden") {
          element.hidden = Boolean(value);
        } else if (key === "style") {
          element.setAttribute("style", value);
        } else if (value === true) {
          element.setAttribute(key, "");
        } else {
          element.setAttribute(key, String(value));
        }
      }
    }
    appendChildren(element, children);
    return element;
  }

  function appendChildren(parent, children) {
    for (const child of children) {
      if (Array.isArray(child)) {
        appendChildren(parent, child);
      } else if (child === null || child === undefined || child === false) {
        continue;
      } else if (child instanceof Node) {
        parent.appendChild(child);
      } else {
        parent.appendChild(document.createTextNode(String(child)));
      }
    }
  }

  function plural(count, one, few, many) {
    return core.plural(count, one, few, many);
  }

  function starPill(stars) {
    if (!stars) {
      return null;
    }
    const label = stars === 2 ? "Priorytet: dwie gwiazdki" : "Priorytet: jedna gwiazdka";
    return h(
      "span",
      { class: "stars", "aria-label": label, title: label },
      "★".repeat(stars)
    );
  }

  function subjectName(question) {
    return state.subjectMap.get(question.subjectId)?.name || question.subjectId;
  }

  function partTitle(question) {
    return state.partMap.get(question.partId)?.title || question.partId;
  }

  function optionElement(value, label, selected) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    option.selected = Boolean(selected);
    return option;
  }

  function buildSelect(id, field, options, selectedValue) {
    const select = h("select", { id, "data-field": field });
    for (const [value, label] of options) {
      select.appendChild(optionElement(String(value), label, String(value) === String(selectedValue)));
    }
    return select;
  }

  function fieldElement(id, label, control, className) {
    return h(
      "div",
      { class: className || "field" },
      h("label", { for: id }, label),
      control
    );
  }

  function subjectOptions(partId) {
    const subjects =
      partId === "all"
        ? data.subjects
        : data.subjects.filter((subject) => subject.partId === partId);
    return [
      ["all", "Wszystkie przedmioty"],
      ...subjects.map((subject) => [subject.id, subject.name]),
    ];
  }

  function fillSubjectSelect(select, partId, selectedValue) {
    const options = subjectOptions(partId);
    const valid = options.some(([value]) => value === selectedValue);
    const nextValue = valid ? selectedValue : "all";
    select.replaceChildren(
      ...options.map(([value, label]) => optionElement(value, label, value === nextValue))
    );
    select.value = nextValue;
    return nextValue;
  }

  const PRIORITY_OPTIONS = [
    ["all", "Wszystkie poziomy"],
    ["starred", "Z gwiazdką (★ lub ★★)"],
    ["double", "Tylko ★★"],
  ];

  const SCOPE_OPTIONS = [
    ["all", "Wszystkie pytania"],
    ["new", "Jeszcze nieuczone"],
    ["review", "Do powtórki"],
  ];

  function panelHeading(eyebrow, id, title, lead) {
    return h(
      "header",
      { class: "panel-heading" },
      h("p", { class: "eyebrow" }, eyebrow),
      h("h2", { class: "panel-title", id, tabindex: "-1" }, title),
      h("p", { class: "panel-lead" }, lead)
    );
  }

  function inlineNodes(runs) {
    return runs.map((run) => {
      let node = run.text;
      if (run.code) {
        node = h("code", { class: "inline-code" }, node);
      }
      if (run.italic) {
        node = h("em", null, node);
      }
      if (run.bold) {
        node = h("strong", null, node);
      }
      return node;
    });
  }

  function answerElement(question) {
    const container = h("div", { class: "answer" });
    for (const block of question.blocks) {
      if (block.type === "p") {
        container.appendChild(h("p", null, ...inlineNodes(block.runs)));
      } else if (block.type === "ul") {
        const list = h("ul", { class: "answer-list" });
        for (const item of block.items) {
          const codeOnly = item.length === 1 && item[0].code;
          if (codeOnly) {
            list.appendChild(
              h(
                "li",
                { class: "answer-code-item" },
                h("pre", { class: "code-block" }, h("code", null, item[0].text))
              )
            );
          } else {
            list.appendChild(h("li", null, ...inlineNodes(item)));
          }
        }
        container.appendChild(list);
      } else if (block.type === "code") {
        container.appendChild(
          h("pre", { class: "code-block" }, h("code", null, block.text))
        );
      }
    }
    return container;
  }

  function setActiveTab(tab) {
    if (state.activeTab === tab) {
      return;
    }
    state.activeTab = tab;
    if (state.libraryTimer) {
      window.clearTimeout(state.libraryTimer);
      state.libraryTimer = null;
    }
    renderActiveTab();

    const tabsY = els.tabbar.getBoundingClientRect().top + window.scrollY;
    if (window.scrollY > tabsY - 10) {
      window.scrollTo({ top: Math.max(0, tabsY - 8), behavior: "auto" });
    }
  }

  function renderActiveTab() {
    const tabs = els.tabbar.querySelectorAll("[role='tab']");
    for (const tab of tabs) {
      const selected = tab.dataset.tab === state.activeTab;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }

    const panels = {
      fiszki: els.panelFiszki,
      quiz: els.panelQuiz,
      przeglad: els.panelPrzeglad,
    };
    for (const [name, panel] of Object.entries(panels)) {
      panel.hidden = name !== state.activeTab;
    }

    if (state.activeTab === "fiszki") {
      renderFlashView();
    } else if (state.activeTab === "quiz") {
      renderQuizView();
    } else {
      renderLibraryView();
    }
  }

  function announce(message) {
    if (!els.announcer) {
      return;
    }
    els.announcer.textContent = "";
    window.setTimeout(() => {
      els.announcer.textContent = message;
    }, 30);
  }

  function focusAt(element, asCardTop) {
    if (!element) {
      return;
    }
    element.focus({ preventScroll: true });
    const target = asCardTop
      ? element.closest(".study-card, .summary-card") || element
      : element;
    target.scrollIntoView({ block: "start" });
  }

  function updateHeaderProgress() {
    const progress = core.getProgress(state.questions, state.statuses);
    els.statKnown.textContent = String(progress.known);
    els.statReview.textContent = String(progress.review);
    els.statFresh.textContent = String(progress.fresh);
    els.progressTrack.setAttribute("aria-valuemax", String(progress.total));
    els.progressTrack.setAttribute("aria-valuenow", String(progress.known));
    els.progressTrack.setAttribute(
      "aria-valuetext",
      `${progress.known} z ${progress.total} pytań oznaczonych jako „Umiem”`
    );
    els.progressFill.style.width = `${progress.percent}%`;
  }

  function showStorageWarning(message) {
    state.storageWarning = message;
    renderStorageWarning();
  }

  function renderStorageWarning() {
    if (!els.storageWarning) {
      return;
    }
    els.storageWarning.textContent = state.storageWarning;
    els.storageWarning.hidden = !state.storageWarning;
  }

  function saveProgress() {
    if (!state.storageAvailable) {
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, core.serializeProgress(state.statuses));
    } catch (error) {
      state.storageAvailable = false;
      showStorageWarning(
        "Nie udało się zapisać postępu. Oznaczenia z tej sesji mogą zniknąć po odświeżeniu strony."
      );
    }
  }

  function clearStoredProgress() {
    if (!state.storageAvailable) {
      return;
    }
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch (error) {
      showStorageWarning(
        "Nie udało się usunąć zapisanego postępu z tej przeglądarki."
      );
    }
  }

  function loadProgress() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      const parsed = core.parseProgress(
        raw,
        new Set(state.questions.map((question) => question.id))
      );
      if (!parsed.ok) {
        showStorageWarning(
          "Nie udało się odczytać zapisanego postępu — zaczynamy od początku."
        );
      }
      return parsed.statuses;
    } catch (error) {
      state.storageAvailable = false;
      showStorageWarning(
        "Ta przeglądarka nie pozwala zapisać postępu. Nauka działa, ale oznaczenia mogą zniknąć po odświeżeniu strony."
      );
      return {};
    }
  }

  function markStatus(questionId, status) {
    state.statuses = core.setStatus(state.statuses, questionId, status);
    saveProgress();
    updateHeaderProgress();
  }

  function currentQuestion(id) {
    return state.questionById.get(id);
  }

  function flashPool() {
    const config = state.flashConfig;
    return core.filterQuestions(
      state.questions,
      {
        partId: config.partId,
        subjectId: config.subjectId,
        priority: config.priority,
        status: config.status,
      },
      state.statuses
    );
  }

  function quizPool() {
    const config = state.quizConfig;
    return core.filterQuestions(
      state.questions,
      {
        partId: config.partId,
        subjectId: config.subjectId,
        priority: config.priority,
        status: config.status,
      },
      state.statuses
    );
  }

  function libraryPool() {
    const config = state.libraryConfig;
    return core.filterQuestions(
      state.questions,
      {
        partId: config.partId,
        subjectId: config.subjectId,
        priority: config.priority,
        status: config.status,
        query: config.query,
      },
      state.statuses
    );
  }

  function availabilityText(count, emptyMessage) {
    if (!count) {
      return emptyMessage;
    }
    return `Dostępne: ${count} ${plural(count, "pytanie", "pytania", "pytań")}.`;
  }

  function emptyPoolMessage(status) {
    if (status === "review") {
      return "Brak pytań oznaczonych jako „Do powtórki”.";
    }
    if (status === "new") {
      return "Brak pytań jeszcze nieuczonych.";
    }
    return "Brak pytań dla wybranych filtrów.";
  }

  function renderFlashView() {
    if (state.flash) {
      if (state.flash.finished) {
        renderFlashSummary();
      } else {
        renderFlashSession();
      }
    } else {
      renderFlashConfig();
    }
  }

  function renderFlashConfig() {
    const config = state.flashConfig;
    const count = flashPool().length;
    const emptyMessage = emptyPoolMessage(config.status);

    const partSelect = buildSelect(
      "flash-part",
      "partId",
      [["all", "Wszystkie części"], ...data.parts.map((part) => [part.id, part.title])],
      config.partId
    );
    const subjectSelect = buildSelect(
      "flash-subject",
      "subjectId",
      subjectOptions(config.partId),
      config.subjectId
    );
    const statusSelect = buildSelect(
      "flash-status",
      "status",
      SCOPE_OPTIONS,
      config.status
    );
    const prioritySelect = buildSelect(
      "flash-priority",
      "priority",
      PRIORITY_OPTIONS,
      config.priority
    );
    const sizeSelect = buildSelect(
      "flash-size",
      "size",
      [
        ["10", "10 fiszek"],
        ["20", "20 fiszek"],
        ["30", "30 fiszek"],
        ["all", "Wszystkie pasujące"],
      ],
      config.size
    );

    els.panelFiszki.replaceChildren(
      panelHeading(
        "Tryb nauki",
        "flash-title",
        "Fiszki",
        "Przypomnij sobie odpowiedź, a potem ją odsłoń i sprawdź, czy ją znasz. Pytania, których nie pamiętasz, oznacz jako „Do powtórki”."
      ),
      h(
        "div",
        { class: "config-card" },
        h(
          "div",
          { class: "config-grid" },
          fieldElement("flash-part", "Część", partSelect),
          fieldElement("flash-subject", "Przedmiot", subjectSelect),
          fieldElement("flash-priority", "Priorytet", prioritySelect),
          fieldElement("flash-status", "Zakres", statusSelect),
          fieldElement("flash-size", "Długość sesji", sizeSelect)
        ),
        h(
          "div",
          { class: "config-actions" },
          h(
            "p",
            {
              class: "availability",
              "data-role": "flash-available",
              "aria-live": "polite",
            },
            availabilityText(count, emptyMessage)
          ),
          h(
            "button",
            {
              type: "button",
              class: "btn btn-primary",
              "data-action": "flash-start",
              disabled: count === 0,
            },
            "Rozpocznij naukę"
          )
        )
      ),
      h(
        "p",
        { class: "panel-note" },
        "Sesja losuje pytania. Możesz też wybrać zakres „Do powtórki”, aby wrócić do materiału, który wymaga utrwalenia."
      )
    );
  }

  function updateFlashAvailability() {
    const count = flashPool().length;
    const available = els.panelFiszki.querySelector('[data-role="flash-available"]');
    const button = els.panelFiszki.querySelector('[data-action="flash-start"]');
    const emptyMessage = emptyPoolMessage(state.flashConfig.status);
    if (available) {
      available.textContent = availabilityText(count, emptyMessage);
    }
    if (button) {
      button.disabled = count === 0;
    }
  }

  function renderQuizView() {
    if (state.quiz) {
      if (state.quiz.finished) {
        renderQuizSummary();
      } else {
        renderQuizSession();
      }
    } else {
      renderQuizConfig();
    }
  }

  function renderQuizConfig() {
    const config = state.quizConfig;
    const count = quizPool().length;

    const partSelect = buildSelect(
      "quiz-part",
      "partId",
      [["all", "Wszystkie części"], ...data.parts.map((part) => [part.id, part.title])],
      config.partId
    );
    const subjectSelect = buildSelect(
      "quiz-subject",
      "subjectId",
      subjectOptions(config.partId),
      config.subjectId
    );
    const prioritySelect = buildSelect(
      "quiz-priority",
      "priority",
      PRIORITY_OPTIONS,
      config.priority
    );
    const statusSelect = buildSelect(
      "quiz-status",
      "status",
      SCOPE_OPTIONS,
      config.status
    );
    const sizeSelect = buildSelect(
      "quiz-size",
      "size",
      [
        ["10", "10 pytań"],
        ["20", "20 pytań"],
        ["30", "30 pytań"],
      ],
      config.size
    );

    els.panelQuiz.replaceChildren(
      panelHeading(
        "Sprawdź się",
        "quiz-title",
        "Quiz",
        "Wybierz odpowiedź, która pasuje do pytania. To quiz rozpoznawczy — wszystkie propozycje pochodzą z materiału źródłowego."
      ),
      h(
        "div",
        { class: "config-card" },
        h(
          "div",
          { class: "config-grid" },
          fieldElement("quiz-part", "Część", partSelect),
          fieldElement("quiz-subject", "Przedmiot", subjectSelect),
          fieldElement("quiz-priority", "Priorytet", prioritySelect),
          fieldElement("quiz-status", "Zakres", statusSelect),
          fieldElement("quiz-size", "Liczba pytań", sizeSelect)
        ),
        h(
          "div",
          { class: "config-actions" },
          h(
            "p",
            {
              class: "availability",
              "data-role": "quiz-available",
              "aria-live": "polite",
            },
            availabilityText(count, emptyPoolMessage(config.status))
          ),
          h(
            "button",
            {
              type: "button",
              class: "btn btn-primary",
              "data-action": "quiz-start",
              disabled: count === 0,
            },
            "Rozpocznij quiz"
          )
        )
      ),
      h(
        "p",
        { class: "panel-note" },
        "Błędne odpowiedzi zostaną automatycznie oznaczone jako „Do powtórki”. Poprawna odpowiedź w quizie nie oznacza jeszcze „Umiem” — do tego służą fiszki."
      )
    );
  }

  function updateQuizAvailability() {
    const count = quizPool().length;
    const available = els.panelQuiz.querySelector('[data-role="quiz-available"]');
    const button = els.panelQuiz.querySelector('[data-action="quiz-start"]');
    if (available) {
      available.textContent = availabilityText(
        count,
        emptyPoolMessage(state.quizConfig.status)
      );
    }
    if (button) {
      button.disabled = count === 0;
    }
  }

  function newFlashSession(ids) {
    return {
      ids: ids.slice(),
      index: 0,
      revealed: false,
      knownCount: 0,
      reviewIds: [],
      finished: false,
    };
  }

  function startFlashWithIds(ids) {
    if (!ids.length) {
      return;
    }
    state.flash = newFlashSession(ids);
    renderActiveTab();
    focusAt(byId("flash-question"), true);
  }

  function startFlashSession() {
    const ids = core.createSession(flashPool(), state.flashConfig.size);
    startFlashWithIds(ids);
  }

  function renderFlashSession() {
    const session = state.flash;
    const question = currentQuestion(session.ids[session.index]);
    if (!question) {
      state.flash = null;
      renderFlashConfig();
      return;
    }
    const total = session.ids.length;
    const position = session.index + 1;
    const percent = Math.round((position / total) * 100);

    const card = h(
      "article",
      {
        class: "study-card flash-card",
        id: "flash-card",
        "aria-labelledby": "flash-question",
      },
      h(
        "div",
        { class: "card-meta" },
        h("span", { class: "subject-badge" }, subjectName(question)),
        starPill(question.stars),
        h("span", { class: "question-number" }, `Pytanie ${question.number}`)
      ),
      h(
        "h2",
        { class: "question-text", id: "flash-question", tabindex: "-1" },
        question.prompt
      )
    );

    if (!session.revealed) {
      card.appendChild(
        h(
          "div",
          { class: "card-actions card-actions-center" },
          h(
            "button",
            {
              type: "button",
              class: "btn btn-primary btn-wide",
              "data-action": "flash-reveal",
              "aria-expanded": "false",
              "aria-controls": "flash-answer",
            },
            "Pokaż odpowiedź"
          ),
          h(
            "p",
            { class: "key-hint" },
            "Skrót: ",
            h("kbd", null, "Spacja")
          )
        )
      );
      card.appendChild(h("div", { id: "flash-answer", hidden: true }));
    } else {
      const answer = answerElement(question);
      answer.id = "flash-answer";
      answer.tabIndex = -1;
      card.appendChild(answer);
      card.appendChild(
        h(
          "div",
          { class: "grade-block" },
          h("p", { class: "grade-label" }, "Czy znasz odpowiedź?"),
          h(
            "div",
            { class: "grade-actions" },
            h(
              "button",
              {
                type: "button",
                class: "btn btn-review btn-wide",
                "data-action": "flash-grade",
                "data-grade": "review",
              },
              "Do powtórki"
            ),
            h(
              "button",
              {
                type: "button",
                class: "btn btn-known btn-wide",
                "data-action": "flash-grade",
                "data-grade": "known",
              },
              "Umiem"
            )
          ),
          h(
            "p",
            { class: "key-hint key-hint-center" },
            h("kbd", null, "1"),
            " do powtórki ",
            h("span", { "aria-hidden": "true" }, "·"),
            " ",
            h("kbd", null, "2"),
            " umiem"
          )
        )
      );
    }

    els.panelFiszki.replaceChildren(
      h(
        "div",
        { class: "session-topline" },
        h(
          "button",
          {
            type: "button",
            class: "btn btn-quiet btn-small",
            "data-action": "flash-exit",
          },
          "Przerwij sesję"
        ),
        h(
          "p",
          { class: "session-count", role: "status" },
          `Fiszka ${position} z ${total}`
        )
      ),
      h(
        "div",
        {
          class: "session-track",
          role: "progressbar",
          "aria-label": "Postęp sesji",
          "aria-valuemin": "1",
          "aria-valuemax": String(total),
          "aria-valuenow": String(position),
          "aria-valuetext": `Fiszka ${position} z ${total}`,
        },
        h("span", { style: `width: ${percent}%` })
      ),
      card
    );
  }

  function renderFlashSummary() {
    const session = state.flash;
    const total = session.ids.length;
    const known = session.knownCount;
    const review = session.reviewIds.length;
    const reviewButton =
      review > 0
        ? h(
            "button",
            {
              type: "button",
              class: "btn btn-primary",
              "data-action": "flash-retry-review",
            },
            review === 1
              ? "Powtórz pytanie do powtórki (1)"
              : `Powtórz pytania do powtórki (${review})`
          )
        : null;

    els.panelFiszki.replaceChildren(
      h(
        "div",
        { class: "summary-card" },
        h("p", { class: "eyebrow" }, "Sesja ukończona"),
        h(
          "h2",
          {
            class: "panel-title",
            id: "flash-summary-title",
            tabindex: "-1",
          },
          "Sesja fiszek zakończona"
        ),
        h(
          "div",
          { class: "summary-stats" },
          h(
            "div",
            { class: "summary-stat" },
            h("strong", null, String(total)),
            h(
              "span",
              null,
              `${plural(total, "pytanie", "pytania", "pytań")} w sesji`
            )
          ),
          h(
            "div",
            { class: "summary-stat summary-stat-known" },
            h("strong", null, String(known)),
            h("span", null, "umiem")
          ),
          h(
            "div",
            { class: "summary-stat summary-stat-review" },
            h("strong", null, String(review)),
            h("span", null, "do powtórki")
          )
        ),
        h(
          "div",
          { class: "summary-actions" },
          reviewButton,
          h(
            "button",
            {
              type: "button",
              class: review ? "btn btn-secondary" : "btn btn-primary",
              "data-action": "flash-new",
            },
            "Nowa sesja"
          )
        )
      )
    );
  }

  function revealFlash() {
    if (!state.flash || state.flash.finished || state.flash.revealed) {
      return;
    }
    state.flash.revealed = true;
    renderActiveTab();
    focusAt(byId("flash-answer"), false);
  }

  function gradeFlash(grade) {
    if (!state.flash || !state.flash.revealed) {
      return;
    }
    const session = state.flash;
    const question = currentQuestion(session.ids[session.index]);
    if (!question) {
      return;
    }

    if (grade === "known") {
      markStatus(question.id, "known");
      session.knownCount += 1;
      announce("Oznaczono jako Umiem.");
    } else {
      markStatus(question.id, "review");
      session.reviewIds.push(question.id);
      announce("Oznaczono jako do powtórki.");
    }

    session.index += 1;
    session.revealed = false;

    if (session.index >= session.ids.length) {
      session.finished = true;
      renderActiveTab();
      focusAt(byId("flash-summary-title"), true);
      announce("Sesja fiszek ukończona.");
    } else {
      renderActiveTab();
      focusAt(byId("flash-question"), true);
    }
  }

  function buildQuizState(ids) {
    const items = [];
    for (const id of ids) {
      const question = currentQuestion(id);
      if (!question) {
        continue;
      }
      const options = core.buildQuizOptions(question, state.questions);
      items.push({
        id,
        options: options.map((option) => option.text),
        correctIndex: options.findIndex((option) => option.correct),
        selected: null,
      });
    }
    return {
      items,
      index: 0,
      correctCount: 0,
      wrongIds: [],
      finished: false,
    };
  }

  function startQuizWithIds(ids) {
    if (!ids.length) {
      return;
    }
    state.quiz = buildQuizState(ids);
    if (!state.quiz.items.length) {
      state.quiz = null;
      return;
    }
    renderActiveTab();
    focusAt(byId("quiz-question"), true);
  }

  function startQuizSession() {
    const ids = core.createSession(quizPool(), state.quizConfig.size);
    startQuizWithIds(ids);
  }

  function renderQuizSession() {
    const quiz = state.quiz;
    const item = quiz.items[quiz.index];
    if (!item) {
      quiz.finished = true;
      renderQuizSummary();
      return;
    }
    const question = currentQuestion(item.id);
    if (!question) {
      quiz.index += 1;
      renderQuizSession();
      return;
    }
    const total = quiz.items.length;
    const position = quiz.index + 1;
    const answered = item.selected !== null;
    const correct = answered && item.selected === item.correctIndex;
    const percent = Math.round((position / total) * 100);
    const correctLetter = String.fromCharCode(65 + item.correctIndex);

    const optionButtons = item.options.map((text, index) => {
      const letter = String.fromCharCode(65 + index);
      const isCorrect = answered && index === item.correctIndex;
      const isWrong = answered && index === item.selected && !isCorrect;
      const classes = ["option"];
      if (isCorrect) {
        classes.push("is-correct");
      }
      if (isWrong) {
        classes.push("is-wrong");
      }
      let resultLabel = null;
      if (isCorrect) {
        resultLabel = h(
          "span",
          { class: "option-result" },
          h("span", { "aria-hidden": "true" }, "✓ "),
          "Poprawna odpowiedź"
        );
      } else if (isWrong) {
        resultLabel = h(
          "span",
          { class: "option-result" },
          h("span", { "aria-hidden": "true" }, "✕ "),
          "Twoja odpowiedź"
        );
      }
      return h(
        "button",
        {
          type: "button",
          class: classes.join(" "),
          "data-action": "quiz-select",
          "data-index": String(index),
          disabled: answered,
        },
        h("span", { class: "option-letter" }, letter),
        h(
          "span",
          { class: "option-body" },
          h("span", { class: "option-text" }, text),
          resultLabel
        )
      );
    });

    const card = h(
      "article",
      {
        class: "study-card quiz-card",
        "aria-labelledby": "quiz-question",
      },
      h(
        "div",
        { class: "card-meta" },
        h("span", { class: "subject-badge" }, subjectName(question)),
        starPill(question.stars),
        h("span", { class: "question-number" }, `Pytanie ${question.number}`)
      ),
      h(
        "h2",
        { class: "question-text", id: "quiz-question", tabindex: "-1" },
        question.prompt
      ),
      h(
        "div",
        {
          class: "quiz-options",
          role: "group",
          "aria-label": "Odpowiedzi do wyboru",
        },
        ...optionButtons
      )
    );

    if (answered) {
      const feedbackTitle = correct
        ? "Poprawna odpowiedź"
        : "Niepoprawna odpowiedź";
      const feedbackDescription = correct
        ? "Dobrze — to właściwa odpowiedź."
        : `Poprawna odpowiedź to opcja ${correctLetter}.`;
      card.appendChild(
        h(
          "div",
          {
            class: `feedback ${correct ? "feedback-correct" : "feedback-wrong"}`,
            id: "quiz-feedback",
            tabindex: "-1",
          },
          h(
            "h3",
            { class: "feedback-title", id: "quiz-feedback-title", tabindex: "-1" },
            feedbackTitle
          ),
          h("p", { class: "feedback-text" }, feedbackDescription),
          h(
            "details",
            { class: "answer-details" },
            h("summary", null, "Pokaż pełną odpowiedź"),
            answerElement(question)
          ),
          h(
            "div",
            { class: "feedback-actions" },
            h(
              "button",
              {
                type: "button",
                class: "btn btn-primary",
                "data-action": "quiz-next",
              },
              quiz.index === total - 1 ? "Zobacz wynik" : "Następne pytanie"
            )
          )
        )
      );
    }

    els.panelQuiz.replaceChildren(
      h(
        "div",
        { class: "session-topline" },
        h(
          "button",
          {
            type: "button",
            class: "btn btn-quiet btn-small",
            "data-action": "quiz-exit",
          },
          "Przerwij quiz"
        ),
        h(
          "p",
          { class: "session-count", role: "status" },
          `Pytanie ${position} z ${total}`
        )
      ),
      h(
        "div",
        {
          class: "session-track",
          role: "progressbar",
          "aria-label": "Postęp quizu",
          "aria-valuemin": "1",
          "aria-valuemax": String(total),
          "aria-valuenow": String(position),
          "aria-valuetext": `Pytanie ${position} z ${total}`,
        },
        h("span", { style: `width: ${percent}%` })
      ),
      card
    );
  }

  function renderQuizSummary() {
    const quiz = state.quiz;
    const total = quiz.items.length;
    const correct = quiz.correctCount;
    const wrong = quiz.wrongIds.length;
    const percent = total ? Math.round((correct / total) * 100) : 0;
    const scoreTitle =
      total === 1
        ? correct === 1
          ? "1 z 1 — poprawna odpowiedź"
          : "0 z 1 — brak poprawnej odpowiedzi"
        : `${correct} z ${total} poprawnych odpowiedzi`;

    const mistakes = quiz.wrongIds
      .map((id) => currentQuestion(id))
      .filter(Boolean)
      .map((question) =>
        h(
          "details",
          { class: "mistake-item" },
          h(
            "summary",
            null,
            h(
              "span",
              { class: "mistake-prompt" },
              `Pytanie ${question.number}: ${question.prompt}`
            )
          ),
          h("div", { class: "mistake-answer" }, answerElement(question))
        )
      );

    const wrongBlock =
      wrong > 0
        ? h(
            "section",
            { class: "mistakes", "aria-labelledby": "quiz-mistakes-title" },
            h("h3", { id: "quiz-mistakes-title" }, "Do powtórki"),
            h(
              "p",
              { class: "mistakes-lead" },
              wrong === 1
                ? "To pytanie oznaczono jako „Do powtórki”. Rozwiń je, aby zobaczyć pełną odpowiedź."
                : "Te pytania oznaczono jako „Do powtórki”. Rozwiń pytanie, aby zobaczyć pełną odpowiedź."
            ),
            ...mistakes
          )
        : h(
            "p",
            { class: "perfect-note" },
            "Wszystkie odpowiedzi poprawne. Świetnie!"
          );

    els.panelQuiz.replaceChildren(
      h(
        "div",
        { class: "summary-card" },
        h("p", { class: "eyebrow" }, "Wynik quizu"),
        h(
          "h2",
          {
            class: "panel-title",
            id: "quiz-summary-title",
            tabindex: "-1",
          },
          scoreTitle
        ),
        h(
          "div",
          { class: "summary-stats" },
          h(
            "div",
            { class: "summary-stat summary-stat-known" },
            h("strong", null, `${percent}%`),
            h("span", null, "skuteczności")
          ),
          h(
            "div",
            { class: "summary-stat summary-stat-known" },
            h("strong", null, String(correct)),
            h("span", null, "poprawnych")
          ),
          h(
            "div",
            { class: "summary-stat summary-stat-review" },
            h("strong", null, String(wrong)),
            h("span", null, "do powtórki")
          )
        ),
        h(
          "div",
          { class: "summary-actions" },
          wrong > 0
            ? h(
                "button",
                {
                  type: "button",
                  class: "btn btn-primary",
                  "data-action": "quiz-retry-wrong",
                },
                `Powtórz błędne (${wrong})`
              )
            : null,
          h(
            "button",
            {
              type: "button",
              class: wrong > 0 ? "btn btn-secondary" : "btn btn-primary",
              "data-action": "quiz-new",
            },
            "Nowy quiz"
          )
        ),
        wrongBlock
      )
    );
  }

  function answerQuiz(index) {
    const quiz = state.quiz;
    if (!quiz || quiz.finished) {
      return;
    }
    const item = quiz.items[quiz.index];
    if (!item || item.selected !== null) {
      return;
    }
    if (index < 0 || index >= item.options.length) {
      return;
    }
    item.selected = index;
    const correct = index === item.correctIndex;
    const question = currentQuestion(item.id);
    if (correct) {
      quiz.correctCount += 1;
    } else if (question) {
      quiz.wrongIds.push(item.id);
      markStatus(item.id, "review");
    }

    renderActiveTab();
    focusAt(byId("quiz-feedback-title"), false);
    announce(
      correct
        ? "Poprawna odpowiedź."
        : "Niepoprawna odpowiedź. Poprawna odpowiedź jest zaznaczona."
    );
  }

  function nextQuizQuestion() {
    const quiz = state.quiz;
    if (!quiz || quiz.finished) {
      return;
    }
    const item = quiz.items[quiz.index];
    if (!item || item.selected === null) {
      return;
    }
    if (quiz.index >= quiz.items.length - 1) {
      quiz.finished = true;
      renderActiveTab();
      focusAt(byId("quiz-summary-title"), true);
      announce(
        `Quiz ukończony. Wynik: ${quiz.correctCount} z ${quiz.items.length} poprawnych odpowiedzi.`
      );
    } else {
      quiz.index += 1;
      renderActiveTab();
      focusAt(byId("quiz-question"), true);
    }
  }

  function renderLibraryView() {
    const config = state.libraryConfig;
    const search = h("input", {
      type: "search",
      id: "library-search",
      "data-field": "query",
      value: config.query,
      placeholder: "np. system operacyjny, printf, złożoność",
      autocomplete: "off",
      spellcheck: "false",
    });
    const partSelect = buildSelect(
      "library-part",
      "partId",
      [["all", "Wszystkie części"], ...data.parts.map((part) => [part.id, part.title])],
      config.partId
    );
    const subjectSelect = buildSelect(
      "library-subject",
      "subjectId",
      subjectOptions(config.partId),
      config.subjectId
    );
    const prioritySelect = buildSelect(
      "library-priority",
      "priority",
      PRIORITY_OPTIONS,
      config.priority
    );
    const statusSelect = buildSelect(
      "library-status",
      "status",
      SCOPE_OPTIONS,
      config.status
    );

    els.panelPrzeglad.replaceChildren(
      panelHeading(
        "Pełny materiał",
        "przeglad-title",
        "Przegląd",
        "Wyszukaj pytanie albo przejrzyj materiał według części i przedmiotów. Rozwiń przedmiot, aby zobaczyć pytania, i pytanie, aby poznać pełną odpowiedź."
      ),
      h(
        "div",
        { class: "config-card library-controls" },
        h(
          "div",
          { class: "config-grid library-grid" },
          fieldElement(
            "library-search",
            "Szukaj w pytaniach i odpowiedziach",
            search,
            "field field-wide"
          ),
          fieldElement("library-part", "Część", partSelect),
          fieldElement("library-subject", "Przedmiot", subjectSelect),
          fieldElement("library-priority", "Priorytet", prioritySelect),
          fieldElement("library-status", "Zakres", statusSelect)
        ),
        h(
          "div",
          { class: "library-clear-row" },
          h(
            "button",
            {
              type: "button",
              class: "btn btn-quiet btn-small",
              "data-action": "library-clear",
              "data-clear-main": "true",
              hidden: !hasLibraryFilters(),
            },
            "Wyczyść filtry"
          )
        )
      ),
      h("div", { class: "library-results", id: "library-results" })
    );
    renderLibraryResults();
  }

  function hasLibraryFilters() {
    const config = state.libraryConfig;
    return Boolean(
      config.query.trim() ||
        config.partId !== "all" ||
        config.subjectId !== "all" ||
        config.priority !== "all" ||
        config.status !== "all"
    );
  }

  function updateLibraryClearButton() {
    const button = els.panelPrzeglad.querySelector('[data-clear-main="true"]');
    if (button) {
      button.hidden = !hasLibraryFilters();
    }
  }

  function renderLibraryResults() {
    const container = byId("library-results");
    if (!container) {
      return;
    }
    const questions = libraryPool();
    const config = state.libraryConfig;
    const query = config.query.trim();
    const autoOpen =
      Boolean(query) || config.subjectId !== "all" || config.status !== "all";

    if (!questions.length) {
      const message = query
        ? `Nie znaleziono pytań dla frazy „${query}”.`
        : emptyPoolMessage(config.status);
      container.replaceChildren(
        h(
          "div",
          { class: "empty-state" },
          h("h3", null, "Brak wyników"),
          h("p", null, message),
          h(
            "button",
            {
              type: "button",
              class: "btn btn-secondary",
              "data-action": "library-clear",
            },
            "Wyczyść filtry"
          )
        )
      );
      return;
    }

    const bySubject = new Map();
    for (const question of questions) {
      if (!bySubject.has(question.subjectId)) {
        bySubject.set(question.subjectId, []);
      }
      bySubject.get(question.subjectId).push(question);
    }

    const countText =
      questions.length === state.questions.length && !hasLibraryFilters()
        ? `Wszystkie pytania: ${questions.length}`
        : `Wyniki: ${questions.length} ${plural(
            questions.length,
            "pytanie",
            "pytania",
            "pytań"
          )}`;

    const groups = h("div", { class: "library-groups" });
    for (const part of data.parts) {
      const partSubjects = data.subjects.filter(
        (subject) => subject.partId === part.id && bySubject.has(subject.id)
      );
      if (!partSubjects.length) {
        continue;
      }
      const section = h(
        "section",
        { class: "part-section", "aria-labelledby": `library-part-${part.id}` },
        h(
          "h3",
          { class: "part-title", id: `library-part-${part.id}` },
          part.title
        )
      );
      for (const subject of partSubjects) {
        const subjectQuestions = bySubject.get(subject.id);
        const questionCards = subjectQuestions.map(renderLibraryQuestion);
        section.appendChild(
          h(
            "details",
            { class: "subject-group", open: autoOpen },
            h(
              "summary",
              { class: "subject-summary" },
              h("span", { class: "chevron", "aria-hidden": "true" }),
              h("span", { class: "subject-summary-text" }, subject.name),
              h(
                "span",
                { class: "group-count" },
                `${subjectQuestions.length} ${plural(
                  subjectQuestions.length,
                  "pytanie",
                  "pytania",
                  "pytań"
                )}`
              )
            ),
            h("div", { class: "subject-questions" }, ...questionCards)
          )
        );
      }
      groups.appendChild(section);
    }

    container.replaceChildren(
      h("p", { class: "results-count", role: "status" }, countText),
      groups
    );
  }

  function renderLibraryQuestion(question) {
    return h(
      "details",
      { class: "question-card" },
      h(
        "summary",
        { class: "question-summary" },
        h("span", { class: "chevron", "aria-hidden": "true" }),
        h(
          "span",
          { class: "question-summary-main" },
          h("span", { class: "question-number" }, `Pytanie ${question.number}`),
          h("span", { class: "question-summary-text" }, question.prompt)
        ),
        starPill(question.stars)
      ),
      h("div", { class: "question-body" }, answerElement(question))
    );
  }

  function scheduleLibraryResults() {
    if (state.libraryTimer) {
      window.clearTimeout(state.libraryTimer);
    }
    state.libraryTimer = window.setTimeout(() => {
      state.libraryTimer = null;
      if (state.activeTab === "przeglad") {
        renderLibraryResults();
      }
    }, 120);
  }

  function clearLibraryFilters() {
    state.libraryConfig = {
      query: "",
      partId: "all",
      subjectId: "all",
      priority: "all",
      status: "all",
    };
    renderLibraryView();
    const input = byId("library-search");
    if (input) {
      input.focus();
    }
  }

  function handleFlashClick(event) {
    const button = event.target.closest("[data-action]");
    if (!button) {
      return;
    }
    const action = button.dataset.action;
    if (action === "flash-start") {
      startFlashSession();
    } else if (action === "flash-exit") {
      state.flash = null;
      renderActiveTab();
      focusAt(byId("flash-title"), true);
    } else if (action === "flash-reveal") {
      revealFlash();
    } else if (action === "flash-grade") {
      gradeFlash(button.dataset.grade);
    } else if (action === "flash-new") {
      state.flash = null;
      renderActiveTab();
      focusAt(byId("flash-title"), true);
    } else if (action === "flash-retry-review") {
      const ids = core.shuffle(state.flash.reviewIds);
      state.flash = null;
      startFlashWithIds(ids);
    }
  }

  function handleFlashChange(event) {
    const field = event.target.dataset.field;
    if (!field) {
      return;
    }
    if (field === "size") {
      state.flashConfig.size = event.target.value === "all" ? "all" : Number(event.target.value);
    } else if (field === "partId") {
      state.flashConfig.partId = event.target.value;
      const subjectSelect = els.panelFiszki.querySelector('[data-field="subjectId"]');
      if (subjectSelect) {
        state.flashConfig.subjectId = fillSubjectSelect(
          subjectSelect,
          state.flashConfig.partId,
          state.flashConfig.subjectId
        );
      }
    } else {
      state.flashConfig[field] = event.target.value;
    }
    updateFlashAvailability();
  }

  function handleQuizClick(event) {
    const button = event.target.closest("[data-action]");
    if (!button) {
      return;
    }
    const action = button.dataset.action;
    if (action === "quiz-start") {
      startQuizSession();
    } else if (action === "quiz-exit") {
      state.quiz = null;
      renderActiveTab();
      focusAt(byId("quiz-title"), true);
    } else if (action === "quiz-select") {
      answerQuiz(Number(button.dataset.index));
    } else if (action === "quiz-next") {
      nextQuizQuestion();
    } else if (action === "quiz-new") {
      state.quiz = null;
      renderActiveTab();
      focusAt(byId("quiz-title"), true);
    } else if (action === "quiz-retry-wrong") {
      const ids = core.shuffle(state.quiz.wrongIds);
      state.quiz = null;
      startQuizWithIds(ids);
    }
  }

  function handleQuizChange(event) {
    const field = event.target.dataset.field;
    if (!field) {
      return;
    }
    if (field === "size") {
      state.quizConfig.size = Number(event.target.value);
    } else if (field === "partId") {
      state.quizConfig.partId = event.target.value;
      const subjectSelect = els.panelQuiz.querySelector('[data-field="subjectId"]');
      if (subjectSelect) {
        state.quizConfig.subjectId = fillSubjectSelect(
          subjectSelect,
          state.quizConfig.partId,
          state.quizConfig.subjectId
        );
      }
    } else {
      state.quizConfig[field] = event.target.value;
    }
    updateQuizAvailability();
  }

  function handleLibraryClick(event) {
    const button = event.target.closest("[data-action]");
    if (button && button.dataset.action === "library-clear") {
      clearLibraryFilters();
    }
  }

  function handleLibraryChange(event) {
    const field = event.target.dataset.field;
    if (!field || field === "query") {
      return;
    }
    if (field === "partId") {
      state.libraryConfig.partId = event.target.value;
      const subjectSelect = els.panelPrzeglad.querySelector('[data-field="subjectId"]');
      if (subjectSelect) {
        state.libraryConfig.subjectId = fillSubjectSelect(
          subjectSelect,
          state.libraryConfig.partId,
          state.libraryConfig.subjectId
        );
      }
    } else {
      state.libraryConfig[field] = event.target.value;
    }
    updateLibraryClearButton();
    renderLibraryResults();
  }

  function handleLibraryInput(event) {
    if (event.target.dataset.field !== "query") {
      return;
    }
    state.libraryConfig.query = event.target.value;
    updateLibraryClearButton();
    scheduleLibraryResults();
  }

  function handleTabClick(event) {
    const button = event.target.closest("[data-tab]");
    if (button) {
      setActiveTab(button.dataset.tab);
    }
  }

  function handleTabKeydown(event) {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(event.key)) {
      return;
    }
    const tabs = Array.from(els.tabbar.querySelectorAll("[role='tab']"));
    const currentIndex = tabs.indexOf(document.activeElement);
    if (currentIndex === -1) {
      return;
    }
    event.preventDefault();
    let nextIndex = currentIndex;
    if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % tabs.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = tabs.length - 1;
    }
    const nextTab = tabs[nextIndex];
    nextTab.focus();
    setActiveTab(nextTab.dataset.tab);
  }

  function handleGlobalKeydown(event) {
    if (document.querySelector("dialog[open]")) {
      return;
    }
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest("input, textarea, select, button, a, summary, [contenteditable='true']")
    ) {
      return;
    }

    if (state.activeTab === "fiszki" && state.flash && !state.flash.finished) {
      if (!state.flash.revealed && (event.key === " " || event.key === "Enter")) {
        event.preventDefault();
        revealFlash();
      } else if (state.flash.revealed && (event.key === "1" || event.key === "2")) {
        event.preventDefault();
        gradeFlash(event.key === "2" ? "known" : "review");
      }
      return;
    }

    if (state.activeTab === "quiz" && state.quiz && !state.quiz.finished) {
      const item = state.quiz.items[state.quiz.index];
      if (!item) {
        return;
      }
      if (item.selected === null && ["1", "2", "3", "4"].includes(event.key)) {
        event.preventDefault();
        answerQuiz(Number(event.key) - 1);
      } else if (item.selected !== null && event.key === "Enter") {
        event.preventDefault();
        nextQuizQuestion();
      }
    }
  }

  function openDialog(dialog) {
    if (typeof dialog.showModal === "function") {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else {
      dialog.setAttribute("open", "");
    }
  }

  function closeDialog(dialog) {
    if (typeof dialog.close === "function") {
      dialog.close();
    } else {
      dialog.removeAttribute("open");
    }
  }

  function resetProgress() {
    closeDialog(els.resetDialog);
    clearStoredProgress();
    state.statuses = {};
    state.flash = null;
    state.quiz = null;
    updateHeaderProgress();
    renderActiveTab();
    const activePanel =
      state.activeTab === "fiszki"
        ? els.panelFiszki
        : state.activeTab === "quiz"
          ? els.panelQuiz
          : els.panelPrzeglad;
    const heading = activePanel?.querySelector(".panel-title");
    if (heading) {
      heading.focus();
    }
    announce("Postęp został wyczyszczony.");
  }

  function bindDialogsAndTabs() {
    els.openHelp.addEventListener("click", () => openDialog(els.helpDialog));
    els.openReset.addEventListener("click", () => openDialog(els.resetDialog));
    els.resetConfirm.addEventListener("click", resetProgress);

    for (const dialog of [els.helpDialog, els.resetDialog]) {
      dialog.addEventListener("click", (event) => {
        if (event.target === dialog || event.target.closest("[data-close-dialog]")) {
          closeDialog(dialog);
        }
      });
    }

    els.tabbar.addEventListener("click", handleTabClick);
    els.tabbar.addEventListener("keydown", handleTabKeydown);
  }

  function bindPanels() {
    els.panelFiszki.addEventListener("click", handleFlashClick);
    els.panelFiszki.addEventListener("change", handleFlashChange);
    els.panelQuiz.addEventListener("click", handleQuizClick);
    els.panelQuiz.addEventListener("change", handleQuizChange);
    els.panelPrzeglad.addEventListener("click", handleLibraryClick);
    els.panelPrzeglad.addEventListener("change", handleLibraryChange);
    els.panelPrzeglad.addEventListener("input", handleLibraryInput);
    document.addEventListener("keydown", handleGlobalKeydown);
  }

  function showDataError(message) {
    if (els.loading) {
      els.loading.hidden = true;
    }
    if (els.progressSummary) {
      els.progressSummary.hidden = true;
    }
    if (els.appContent) {
      els.appContent.hidden = true;
    }
    if (els.appError) {
      els.appError.textContent = message;
      els.appError.hidden = false;
    }
  }

  function init() {
    assignElements();

    if (!core || !data || !Array.isArray(data.questions)) {
      showDataError(
        "Nie udało się wczytać danych pytań. Sprawdź, czy plik data/questions.js znajduje się obok strony i odśwież stronę."
      );
      return;
    }

    state.questions = data.questions;
    state.questionById = new Map(data.questions.map((question) => [question.id, question]));
    state.subjectMap = new Map(data.subjects.map((subject) => [subject.id, subject]));
    state.partMap = new Map(data.parts.map((part) => [part.id, part]));

    if (data.meta) {
      if (data.meta.title) {
        els.pageTitle.textContent = data.meta.title;
        document.title = `${data.meta.title} — fiszki i quiz`;
      }
      if (data.meta.subtitle) {
        els.pageSubtitle.textContent = data.meta.subtitle;
      }
    }

    state.statuses = loadProgress();
    renderStorageWarning();
    bindDialogsAndTabs();
    bindPanels();

    els.loading.hidden = true;
    els.appContent.hidden = false;
    els.progressSummary.hidden = false;
    updateHeaderProgress();
    renderActiveTab();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
