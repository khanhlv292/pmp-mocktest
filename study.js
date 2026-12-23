"use strict";

(() => {
  const STORAGE_KEY = "pmp-study-history-v1";
  const SCHEMA_VERSION = 1;
  const EXPECTED_QUESTION_COUNT = 359;
  const MAX_COMPLETED_ATTEMPTS = 20;
  const elements = {
    message: document.getElementById("app-message"),
    setupScreen: document.getElementById("setup-screen"),
    examScreen: document.getElementById("exam-screen"),
    launchPanel: document.getElementById("study-launch-panel"),
    bankSummary: document.getElementById("study-bank-summary"),
    progressSummary: document.getElementById("study-progress-summary"),
    historyList: document.getElementById("study-history-list"),
    newButton: document.getElementById("study-new-button"),
    resumeButton: document.getElementById("study-resume-button"),
    screen: document.getElementById("study-screen"),
    homeButton: document.getElementById("study-home-button"),
    attemptLabel: document.getElementById("study-attempt-label"),
    completion: document.getElementById("study-completion"),
    completionScore: document.getElementById("study-completion-score"),
    completionSummary: document.getElementById("study-completion-summary"),
    reviewButton: document.getElementById("study-review-button"),
    newFromCompletionButton: document.getElementById("study-new-from-completion-button"),
    homeFromCompletionButton: document.getElementById("study-home-from-completion-button"),
    questionPanel: document.getElementById("study-question-panel"),
    position: document.getElementById("study-position"),
    answerStatus: document.getElementById("study-answer-status"),
    progress: document.querySelector("#study-question-panel .progress-track"),
    progressFill: document.getElementById("study-progress-fill"),
    questionText: document.getElementById("study-question-text"),
    selectionHint: document.getElementById("study-selection-hint"),
    answerList: document.getElementById("study-answer-list"),
    reviewDetails: document.getElementById("study-review-details"),
    answerResult: document.getElementById("study-answer-result"),
    explanationBlock: document.getElementById("study-explanation-block"),
    explanationText: document.getElementById("study-explanation-text"),
    tipBlock: document.getElementById("study-tip-block"),
    tipText: document.getElementById("study-tip-text"),
    actionStatus: document.getElementById("study-action-status"),
    previousButton: document.getElementById("study-previous-button"),
    submitButton: document.getElementById("study-submit-button"),
    nextButton: document.getElementById("study-next-button"),
    summaryButton: document.getElementById("study-summary-button"),
    finishReviewButton: document.getElementById("study-finish-review-button"),
  };

  let questions = [];
  let questionById = new Map();
  let bankVersion = "";
  let store = { schemaVersion: SCHEMA_VERSION, attempts: [] };
  let attempt = null;
  let viewingSummary = false;
  let bankReady = false;

  function showMessage(message) {
    elements.message.textContent = message;
    elements.message.hidden = false;
  }

  function makeId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
  }

  function fingerprint(items) {
    const text = JSON.stringify(items);
    let hash = 0x811c9dc5;
    for (let index = 0; index < text.length; index += 1) {
      hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, "0");
  }

  function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function validateStore(data) {
    if (!isPlainObject(data) || data.schemaVersion !== SCHEMA_VERSION
        || !Array.isArray(data.attempts) || data.attempts.length > 1000) {
      throw new Error("Dữ liệu Luyện đề đã lưu không đúng định dạng hoặc phiên bản không được hỗ trợ.");
    }
    const ids = new Set();
    data.attempts.forEach((saved) => {
      if (!isPlainObject(saved) || typeof saved.id !== "string" || !saved.id
          || ids.has(saved.id) || saved.mode !== "study"
          || typeof saved.bankVersion !== "string"
          || !Array.isArray(saved.questionIds) || saved.questionIds.length !== EXPECTED_QUESTION_COUNT
          || new Set(saved.questionIds).size !== EXPECTED_QUESTION_COUNT
          || !saved.questionIds.every((id) => questionById.has(id))
          || !Number.isInteger(saved.currentIndex)
          || saved.currentIndex < 0 || saved.currentIndex >= saved.questionIds.length
          || !isPlainObject(saved.answers)
          || !Number.isFinite(saved.startedAt) || !Number.isFinite(saved.updatedAt)
          || (saved.status !== "in_progress" && saved.status !== "completed")
          || (saved.status === "completed" && !Number.isFinite(saved.completedAt))
          || (saved.status === "in_progress" && saved.completedAt !== null)) {
        throw new Error("Một lượt luyện đã lưu có dữ liệu không hợp lệ.");
      }
      ids.add(saved.id);
      Object.entries(saved.answers).forEach(([questionId, answer]) => {
        const question = questionById.get(questionId);
        if (!saved.questionIds.includes(questionId) || !isPlainObject(answer)
            || !Array.isArray(answer.selectedOptionIds)
            || new Set(answer.selectedOptionIds).size !== answer.selectedOptionIds.length
            || !answer.selectedOptionIds.every((id) => question.options.some((option) => option.id === id))
            || (answer.submittedAt !== null && !Number.isFinite(answer.submittedAt))
            || (answer.submittedAt === null && answer.isCorrect !== null)
            || (answer.submittedAt !== null && typeof answer.isCorrect !== "boolean")) {
          throw new Error("Câu trả lời trong lượt luyện đã lưu không hợp lệ.");
        }
      });
      const allSubmitted = saved.questionIds.every((id) => {
        const answer = saved.answers[id];
        return answer && answer.submittedAt !== null;
      });
      if ((saved.status === "completed") !== allSubmitted) {
        throw new Error("Trạng thái hoàn thành của lượt luyện không khớp với câu trả lời.");
      }
    });
    return data;
  }

  function loadStore() {
    let raw;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      throw new Error("Không thể đọc tiến độ Luyện đề trên trình duyệt. Chi tiết: " + error.message);
    }
    if (!raw) return { schemaVersion: SCHEMA_VERSION, attempts: [] };
    try {
      return validateStore(JSON.parse(raw));
    } catch (error) {
      throw new Error("Không thể khôi phục tiến độ Luyện đề: " + error.message);
    }
  }

  function trimCompletedAttempts(data) {
    const completed = data.attempts
      .filter((saved) => saved.status === "completed")
      .sort((first, second) => second.completedAt - first.completedAt)
      .slice(0, MAX_COMPLETED_ATTEMPTS);
    const retainedIds = new Set(completed.map((saved) => saved.id));
    data.attempts = data.attempts.filter((saved) =>
      saved.status === "in_progress" || retainedIds.has(saved.id));
    return data;
  }

  function persistStore() {
    if (attempt) attempt.updatedAt = Date.now();
    try {
      store = trimCompletedAttempts(store);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
      renderEntry();
      return true;
    } catch (error) {
      showMessage("Không thể lưu tiến độ Luyện đề. Bài vẫn đang mở trong phiên này. Chi tiết: " + error.message);
      return false;
    }
  }

  function makeBlankAnswer() {
    return { selectedOptionIds: [], submittedAt: null, isCorrect: null };
  }

  function createAttempt() {
    if (!bankReady) {
      showMessage("Luyện đề chưa sẵn sàng. Hãy đợi ngân hàng câu hỏi tải xong rồi thử lại.");
      return;
    }
    const unfinished = store.attempts.some((saved) => saved.status === "in_progress");
    if (unfinished && !window.confirm(
      "Lượt đang làm sẽ được giữ lại để tiếp tục sau. Bạn muốn bắt đầu một lượt mới?"
    )) return;
    const now = Date.now();
    attempt = {
      id: makeId(),
      mode: "study",
      bankVersion,
      questionIds: questions.map((question) => question.id),
      currentIndex: 0,
      answers: Object.fromEntries(questions.map((question) => [question.id, makeBlankAnswer()])),
      startedAt: now,
      updatedAt: now,
      completedAt: null,
      status: "in_progress",
    };
    store.attempts.push(attempt);
    viewingSummary = false;
    persistStore();
    showStudyScreen();
  }

  function correctCount(saved) {
    return saved.questionIds.reduce((total, id) =>
      total + (saved.answers[id] && saved.answers[id].isCorrect ? 1 : 0), 0);
  }

  function submittedCount(saved) {
    return saved.questionIds.reduce((total, id) =>
      total + (saved.answers[id] && saved.answers[id].submittedAt !== null ? 1 : 0), 0);
  }

  function sortedAttempts() {
    return store.attempts.slice().sort((first, second) => second.updatedAt - first.updatedAt);
  }

  function renderEntry() {
    if (!bankReady) return;
    const attempts = sortedAttempts();
    const completed = attempts.filter((saved) => saved.status === "completed");
    const unfinished = attempts.find((saved) => saved.status === "in_progress");
    elements.progressSummary.textContent = completed.length
      ? completed.length + " lượt đã hoàn thành · tối đa lưu " + MAX_COMPLETED_ATTEMPTS + " lượt gần nhất."
      : "Chưa có lượt luyện nào. Mỗi lượt gồm đủ " + EXPECTED_QUESTION_COUNT + " câu.";
    elements.resumeButton.hidden = !unfinished;
    elements.resumeButton.textContent = unfinished
      ? "Tiếp tục lượt đang làm (" + submittedCount(unfinished) + "/" + EXPECTED_QUESTION_COUNT + ")"
      : "Tiếp tục lượt gần nhất";
    elements.newButton.textContent = attempts.length ? "Bắt đầu lượt mới" : "Bắt đầu lượt luyện";
    elements.historyList.replaceChildren();
    if (!attempts.length) {
      const empty = document.createElement("div");
      empty.className = "history-empty";
      empty.textContent = "Các lượt luyện đã hoàn thành sẽ xuất hiện ở đây.";
      elements.historyList.append(empty);
      return;
    }
    attempts.slice(0, MAX_COMPLETED_ATTEMPTS).forEach((saved) => {
      const item = document.createElement("article");
      item.className = "history-item";
      const details = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = saved.status === "completed"
        ? "Lượt luyện · " + new Date(saved.completedAt).toLocaleString("vi-VN")
        : "Đang làm dở · " + new Date(saved.updatedAt).toLocaleString("vi-VN");
      const summary = document.createElement("p");
      summary.textContent = saved.status === "completed"
        ? correctCount(saved) + " / " + EXPECTED_QUESTION_COUNT + " câu đúng"
        : submittedCount(saved) + " / " + EXPECTED_QUESTION_COUNT + " câu đã gửi";
      details.append(title, summary);
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button-secondary";
      const versionMatches = saved.bankVersion === bankVersion;
      button.textContent = saved.status === "completed" ? "Xem lại" : "Tiếp tục";
      button.disabled = !versionMatches;
      button.title = versionMatches ? "" : "Ngân hàng câu hỏi đã thay đổi; không thể khôi phục lượt này.";
      button.addEventListener("click", () => openAttempt(saved));
      item.append(details, button);
      elements.historyList.append(item);
    });
  }

  function openAttempt(saved) {
    if (saved.bankVersion !== bankVersion) {
      showMessage("Ngân hàng câu hỏi đã thay đổi so với lượt này. Lượt cũ vẫn được giữ trong lịch sử nhưng không thể tiếp tục hoặc xem lại.");
      return;
    }
    attempt = saved;
    viewingSummary = saved.status === "completed";
    showStudyScreen();
  }

  function showStudyScreen() {
    elements.setupScreen.hidden = true;
    elements.examScreen.hidden = true;
    elements.screen.hidden = false;
    window.scrollTo({ top: 0, behavior: "smooth" });
    renderStudy();
  }

  function returnHome() {
    elements.screen.hidden = true;
    elements.examScreen.hidden = true;
    elements.setupScreen.hidden = false;
    renderEntry();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function currentQuestion() {
    return questionById.get(attempt.questionIds[attempt.currentIndex]) || null;
  }

  function isCorrect(question, selectedIds) {
    const selected = selectedIds.slice().sort();
    const expected = question.correctOptionIds.slice().sort();
    return selected.length === expected.length
      && selected.every((optionId, index) => optionId === expected[index]);
  }

  function renderCompletion() {
    const correct = correctCount(attempt);
    const percent = Math.round((correct / EXPECTED_QUESTION_COUNT) * 100);
    elements.completionScore.textContent = correct + " / " + EXPECTED_QUESTION_COUNT + " câu đúng · " + percent + "%";
    elements.completionSummary.textContent = "Bạn đã hoàn thành lượt này. Kết quả được lưu riêng; chọn “Luyện lại từ đầu” để bắt đầu lượt mới mà không ghi đè lượt cũ.";
    elements.completion.hidden = !viewingSummary;
    elements.questionPanel.hidden = viewingSummary;
  }

  function renderStudy() {
    const completed = attempt.status === "completed";
    elements.attemptLabel.textContent = completed
      ? "Lượt hoàn thành · " + new Date(attempt.completedAt).toLocaleString("vi-VN")
      : "Đã gửi " + submittedCount(attempt) + " / " + EXPECTED_QUESTION_COUNT + " câu · Tiến độ được tự động lưu";
    if (completed) {
      renderCompletion();
      if (viewingSummary) return;
    } else {
      elements.completion.hidden = true;
      elements.questionPanel.hidden = false;
    }

    const question = currentQuestion();
    if (!question) {
      showMessage("Không tìm thấy câu hỏi hiện tại trong ngân hàng. Tiến độ được giữ nguyên; hãy kiểm tra dữ liệu câu hỏi.");
      return;
    }
    const index = attempt.currentIndex;
    const answer = attempt.answers[question.id];
    const selected = answer.selectedOptionIds;
    const submitted = answer.submittedAt !== null;
    const reviewing = completed;
    const progress = Math.round((submittedCount(attempt) / EXPECTED_QUESTION_COUNT) * 100);

    elements.position.textContent = "CÂU " + (index + 1) + " / " + EXPECTED_QUESTION_COUNT;
    elements.progressFill.style.width = progress + "%";
    elements.progress.setAttribute("aria-valuenow", String(progress));
    elements.questionText.textContent = question.question;
    elements.selectionHint.textContent = question.correctOptionIds.length > 1
      ? "Chọn tất cả đáp án đúng."
      : "Chọn một đáp án.";
    elements.answerStatus.textContent = submitted ? "Đã gửi" : "";
    elements.answerList.replaceChildren();

    question.options.forEach((option) => {
      const label = document.createElement("label");
      label.className = "answer-option";
      if (selected.includes(option.id)) label.classList.add("is-selected");
      const input = document.createElement("input");
      input.type = question.correctOptionIds.length > 1 ? "checkbox" : "radio";
      input.name = "study-answer-" + question.id;
      input.value = option.id;
      input.checked = selected.includes(option.id);
      input.disabled = submitted || reviewing;
      input.addEventListener("change", () => {
        if (input.disabled) return;
        if (input.type === "radio") {
          answer.selectedOptionIds = [option.id];
        } else {
          const chosen = new Set(answer.selectedOptionIds);
          if (input.checked) chosen.add(option.id);
          else chosen.delete(option.id);
          answer.selectedOptionIds = Array.from(chosen);
        }
        persistStore();
        renderStudy();
      });
      const text = document.createElement("span");
      text.textContent = option.text;
      label.append(input, text);
      if (submitted) {
        const correctOption = question.correctOptionIds.includes(option.id);
        label.classList.toggle("is-correct", correctOption);
        label.classList.toggle("is-incorrect", selected.includes(option.id) && !correctOption);
      }
      elements.answerList.append(label);
    });

    elements.reviewDetails.hidden = !submitted;
    if (submitted) {
      elements.answerResult.className = "answer-result "
        + (answer.isCorrect ? "is-correct" : "is-incorrect");
      elements.answerResult.textContent = answer.isCorrect
        ? "Chính xác — bạn đã chọn đủ và chỉ chọn các đáp án đúng."
        : "Chưa chính xác. Đáp án đúng: " + question.correctOptionIds.join(", ") + ".";
      elements.explanationBlock.hidden = !question.explanation;
      elements.explanationText.textContent = question.explanation;
      elements.tipBlock.hidden = !question.tip;
      elements.tipText.textContent = question.tip;
    }

    elements.previousButton.disabled = index === 0;
    elements.submitButton.hidden = submitted || reviewing;
    elements.submitButton.disabled = !selected.length;
    elements.nextButton.hidden = !submitted || index === attempt.questionIds.length - 1;
    elements.summaryButton.hidden = !completed || viewingSummary;
    elements.finishReviewButton.hidden = !reviewing;
    elements.actionStatus.textContent = completed
      ? (reviewing ? "Đang xem lại lượt đã hoàn thành" : "Đã hoàn thành đủ 359 câu")
      : (submitted ? "Kết quả câu này đã lưu" : "Chọn đáp án rồi gửi để xem kết quả");
  }

  function submitCurrentAnswer() {
    if (!attempt || attempt.status !== "in_progress") return;
    const question = currentQuestion();
    const answer = attempt.answers[question.id];
    if (!answer.selectedOptionIds.length || answer.submittedAt !== null) return;
    answer.isCorrect = isCorrect(question, answer.selectedOptionIds);
    answer.submittedAt = Date.now();
    const finished = attempt.questionIds.every((id) => attempt.answers[id].submittedAt !== null);
    if (finished) {
      attempt.status = "completed";
      attempt.completedAt = Date.now();
      viewingSummary = false;
    }
    persistStore();
    renderStudy();
  }

  async function initialize() {
    elements.newButton.disabled = true;
    try {
      const response = await fetch("data/questions.json", { cache: "no-store" });
      if (!response.ok) throw new Error("HTTP " + response.status + " khi tải ngân hàng câu hỏi.");
      const payload = await response.json();
      if (!payload || payload.schemaVersion !== 1 || !Array.isArray(payload.questions)
          || !payload.summary || payload.summary.totalRows !== EXPECTED_QUESTION_COUNT) {
        throw new Error("Ngân hàng dữ liệu không có đủ 359 dòng câu hỏi.");
      }
      questions = payload.questions.filter((question) => question.eligible
        && question.id && question.question
        && Array.isArray(question.options) && question.options.length
        && Array.isArray(question.correctOptionIds) && question.correctOptionIds.length
        && question.correctOptionIds.every((id) => question.options.some((option) => option.id === id)));
      if (questions.length !== EXPECTED_QUESTION_COUNT) {
        throw new Error("Chỉ có " + questions.length + " câu đủ dữ liệu chấm; cần đủ 359 câu.");
      }
      questionById = new Map(questions.map((question) => [question.id, question]));
      bankVersion = fingerprint(questions);
      store = loadStore();
      bankReady = true;
      elements.bankSummary.textContent = EXPECTED_QUESTION_COUNT
        + " câu theo thứ tự ngân hàng · không giới hạn thời gian · gửi từng câu để xem giải thích và tips.";
      elements.newButton.disabled = false;
      renderEntry();
    } catch (error) {
      showMessage("Không thể khởi tạo Luyện đề. " + error.message);
      elements.bankSummary.textContent = "Luyện đề chưa sẵn sàng.";
      elements.progressSummary.textContent = "Hãy sửa dữ liệu hoặc tiến độ đã lưu rồi tải lại trang.";
    }
  }

  elements.newButton.addEventListener("click", createAttempt);
  document.addEventListener("pmp:start-study", createAttempt);
  elements.resumeButton.addEventListener("click", () => {
    const unfinished = sortedAttempts().find((saved) => saved.status === "in_progress");
    if (unfinished) openAttempt(unfinished);
  });
  elements.homeButton.addEventListener("click", returnHome);
  elements.homeFromCompletionButton.addEventListener("click", returnHome);
  elements.newFromCompletionButton.addEventListener("click", createAttempt);
  elements.reviewButton.addEventListener("click", () => {
    viewingSummary = false;
    attempt.currentIndex = 0;
    persistStore();
    renderStudy();
  });
  elements.summaryButton.addEventListener("click", () => {
    viewingSummary = true;
    renderStudy();
  });
  elements.finishReviewButton.addEventListener("click", () => {
    viewingSummary = true;
    renderStudy();
  });
  elements.previousButton.addEventListener("click", () => {
    if (!attempt || attempt.currentIndex === 0) return;
    attempt.currentIndex -= 1;
    persistStore();
    renderStudy();
  });
  elements.nextButton.addEventListener("click", () => {
    if (!attempt || attempt.currentIndex >= attempt.questionIds.length - 1) return;
    attempt.currentIndex += 1;
    persistStore();
    renderStudy();
  });
  elements.submitButton.addEventListener("click", submitCurrentAnswer);

  initialize();
})();
