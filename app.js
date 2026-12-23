"use strict";

(() => {
  const STORAGE_KEY = "pmp-mock-test-attempt-v1";
  const HISTORY_STORAGE_KEY = "pmp-mock-test-history-v1";
  const HISTORY_FORMAT = "pmp-mock-test-history";
  const HISTORY_SCHEMA_VERSION = 1;
  const MAX_HISTORY_ATTEMPTS = 20;
  const elements = {
    message: document.getElementById("app-message"),
    setupScreen: document.getElementById("setup-screen"),
    examScreen: document.getElementById("exam-screen"),
    setupForm: document.getElementById("setup-form"),
    questionCount: document.getElementById("question-count"),
    duration: document.getElementById("exam-duration"),
    startButton: document.getElementById("start-button"),
    resumeButton: document.getElementById("resume-button"),
    exportHistoryButton: document.getElementById("export-history-button"),
    importHistoryButton: document.getElementById("import-history-button"),
    historyFileInput: document.getElementById("history-file-input"),
    historySummary: document.getElementById("history-summary"),
    historyList: document.getElementById("history-list"),
    bankSummary: document.getElementById("bank-summary"),
    examTitle: document.getElementById("exam-title"),
    timer: document.getElementById("timer-display"),
    timerCard: document.querySelector(".timer-card"),
    submitButton: document.getElementById("submit-button"),
    resultBanner: document.getElementById("result-banner"),
    position: document.getElementById("question-position"),
    progress: document.querySelector(".progress-track"),
    progressFill: document.getElementById("progress-fill"),
    questionText: document.getElementById("question-text"),
    selectionHint: document.getElementById("selection-hint"),
    answerList: document.getElementById("answer-list"),
    flagButton: document.getElementById("flag-button"),
    flagLabel: document.getElementById("flag-label"),
    previousButton: document.getElementById("previous-button"),
    nextButton: document.getElementById("next-button"),
    answerStatus: document.getElementById("answer-status"),
    paletteTitle: document.getElementById("palette-title"),
    paletteSummary: document.getElementById("palette-summary"),
    palette: document.getElementById("question-palette"),
    reviewDetails: document.getElementById("review-details"),
    answerResult: document.getElementById("answer-result"),
    explanationBlock: document.getElementById("explanation-block"),
    explanationText: document.getElementById("explanation-text"),
    tipBlock: document.getElementById("tip-block"),
    tipText: document.getElementById("tip-text"),
    finishReviewButton: document.getElementById("finish-review-button"),
  };

  let questions = [];
  let eligibleQuestions = [];
  let attempt = null;
  let historyReview = false;
  let historyData = { schemaVersion: HISTORY_SCHEMA_VERSION, attempts: [], questionSnapshots: {} };
  let bankVersion = "";
  let timerInterval = null;
  let mockDuration = elements.duration.value;
  let previousQuestionCount = elements.questionCount.value;

  function showMessage(message) {
    elements.message.textContent = message;
    elements.message.hidden = false;
  }

  function clearMessage() {
    elements.message.textContent = "";
    elements.message.hidden = true;
  }

  function makeAttemptId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
  }

  function fingerprintQuestionBank(items) {
    const text = JSON.stringify(items);
    let first = 0x811c9dc5;
    let second = 0x9e3779b9;
    for (let index = 0; index < text.length; index += 1) {
      const code = text.charCodeAt(index);
      first = Math.imul(first ^ code, 0x01000193);
      second = Math.imul(second ^ code, 0x85ebca6b);
    }
    return (first >>> 0).toString(16).padStart(8, "0")
      + (second >>> 0).toString(16).padStart(8, "0");
  }

  function snapshotKey(version, questionId) {
    return version + "::" + questionId;
  }

  function makeQuestionSnapshot(question) {
    return {
      id: question.id,
      question: question.question,
      options: question.options.map((option) => ({ id: option.id, text: option.text })),
      correctOptionIds: question.correctOptionIds.slice(),
      explanation: question.explanation || "",
      tip: question.tip || "",
    };
  }

  function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function validateQuestionSnapshot(snapshot, expectedId) {
    return isPlainObject(snapshot)
      && snapshot.id === expectedId
      && typeof snapshot.question === "string"
      && Array.isArray(snapshot.options)
      && snapshot.options.length > 0
      && snapshot.options.every((option) => isPlainObject(option)
        && typeof option.id === "string" && typeof option.text === "string")
      && new Set(snapshot.options.map((option) => option.id)).size === snapshot.options.length
      && Array.isArray(snapshot.correctOptionIds)
      && snapshot.correctOptionIds.length > 0
      && new Set(snapshot.correctOptionIds).size === snapshot.correctOptionIds.length
      && snapshot.correctOptionIds.every((id) => snapshot.options.some((option) => option.id === id))
      && typeof snapshot.explanation === "string"
      && typeof snapshot.tip === "string";
  }

  function validateHistoryData(data) {
    if (!isPlainObject(data) || data.schemaVersion !== HISTORY_SCHEMA_VERSION
        || !Array.isArray(data.attempts) || data.attempts.length > 1000
        || !isPlainObject(data.questionSnapshots)) {
      throw new Error("Tệp không đúng định dạng lịch sử PMP hoặc phiên bản không được hỗ trợ.");
    }

    const ids = new Set();
    data.attempts.forEach((saved) => {
      if (!isPlainObject(saved) || typeof saved.id !== "string" || !saved.id
          || ids.has(saved.id) || typeof saved.bankVersion !== "string" || !saved.bankVersion
          || !Array.isArray(saved.questionIds) || !saved.questionIds.length
          || saved.questionIds.length > 1000
          || !saved.questionIds.every((id) => typeof id === "string" && id)
          || new Set(saved.questionIds).size !== saved.questionIds.length
          || !Number.isInteger(saved.currentIndex)
          || saved.currentIndex < 0 || saved.currentIndex >= saved.questionIds.length
          || !isPlainObject(saved.answers) || !Array.isArray(saved.flaggedIds)
          || !saved.flaggedIds.every((id) => typeof id === "string")
          || !Number.isFinite(saved.startedAt) || !Number.isFinite(saved.submittedAt)
          || saved.submittedAt < saved.startedAt
          || (saved.durationSeconds !== null
            && (!Number.isFinite(saved.durationSeconds) || saved.durationSeconds <= 0))
          || saved.submitted !== true) {
        throw new Error("Một bài thi trong lịch sử có dữ liệu không hợp lệ.");
      }
      ids.add(saved.id);
      if (!saved.flaggedIds.every((id) => saved.questionIds.includes(id))) {
        throw new Error("Lịch sử chứa câu được đánh dấu không thuộc bài thi.");
      }
      saved.questionIds.forEach((questionId) => {
        const snapshot = data.questionSnapshots[snapshotKey(saved.bankVersion, questionId)];
        const selected = saved.answers[questionId];
        if (!validateQuestionSnapshot(snapshot, questionId)
            || !Array.isArray(selected)
            || new Set(selected).size !== selected.length
            || !selected.every((optionId) => snapshot.options.some((option) => option.id === optionId))) {
          throw new Error("Lịch sử thiếu dữ liệu câu hỏi hoặc đáp án không hợp lệ.");
        }
      });
    });
    return data;
  }

  function readHistory() {
    let raw;
    try {
      raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    } catch (error) {
      showMessage("Không thể đọc lịch sử trên trình duyệt. Chi tiết: " + error.message);
      return { schemaVersion: HISTORY_SCHEMA_VERSION, attempts: [], questionSnapshots: {} };
    }
    if (!raw) return { schemaVersion: HISTORY_SCHEMA_VERSION, attempts: [], questionSnapshots: {} };
    try {
      return validateHistoryData(JSON.parse(raw));
    } catch (error) {
      showMessage("Không thể đọc lịch sử đã lưu: " + error.message);
      return { schemaVersion: HISTORY_SCHEMA_VERSION, attempts: [], questionSnapshots: {} };
    }
  }

  function trimHistory(data) {
    data.attempts.sort((first, second) => second.submittedAt - first.submittedAt);
    data.attempts = data.attempts.slice(0, MAX_HISTORY_ATTEMPTS);
    const referencedSnapshots = new Set();
    data.attempts.forEach((saved) => {
      saved.questionIds.forEach((questionId) => {
        referencedSnapshots.add(snapshotKey(saved.bankVersion, questionId));
      });
    });
    Object.keys(data.questionSnapshots).forEach((key) => {
      if (!referencedSnapshots.has(key)) delete data.questionSnapshots[key];
    });
    return data;
  }

  function persistHistory(data) {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(data));
      historyData = data;
      renderHistoryList();
      return true;
    } catch (error) {
      showMessage("Không thể lưu lịch sử trên trình duyệt. Bài thi vẫn có thể xem trong phiên này. Chi tiết: " + error.message);
      return false;
    }
  }

  function saveCompletedAttempt(completedAttempt) {
    if (!completedAttempt || !completedAttempt.submitted) return false;
    const completedId = completedAttempt.id || makeAttemptId();
    if (historyData.attempts.some((saved) => saved.id === completedId)) return true;
    const savedAttempt = {
      id: completedId,
      bankVersion: completedAttempt.bankVersion || bankVersion,
      questionIds: completedAttempt.questionIds.slice(),
      currentIndex: 0,
      answers: JSON.parse(JSON.stringify(completedAttempt.answers)),
      flaggedIds: completedAttempt.flaggedIds.slice(),
      startedAt: completedAttempt.startedAt,
      submittedAt: completedAttempt.submittedAt,
      durationSeconds: completedAttempt.durationSeconds,
      submitted: true,
    };
    const nextHistory = JSON.parse(JSON.stringify(historyData));
    nextHistory.attempts.push(savedAttempt);
    savedAttempt.questionIds.forEach((questionId) => {
      const question = eligibleQuestions.find((item) => item.id === questionId);
      if (!question) return;
      nextHistory.questionSnapshots[snapshotKey(savedAttempt.bankVersion, questionId)]
        = makeQuestionSnapshot(question);
    });
    return persistHistory(trimHistory(nextHistory));
  }

  function renderHistoryList() {
    const attempts = historyData.attempts;
    elements.historyList.replaceChildren();
    elements.exportHistoryButton.disabled = attempts.length === 0;
    elements.historySummary.textContent = attempts.length
      ? attempts.length + " / " + MAX_HISTORY_ATTEMPTS + " bài thi đã lưu."
      : "Chưa có bài thi nào được lưu.";
    if (!attempts.length) {
      const empty = document.createElement("div");
      empty.className = "history-empty";
      empty.textContent = "Hoàn thành bài thi để kết quả xuất hiện ở đây.";
      elements.historyList.append(empty);
      return;
    }

    attempts.forEach((saved) => {
      const correct = saved.questionIds.reduce((total, questionId) => {
        const question = historyData.questionSnapshots[snapshotKey(saved.bankVersion, questionId)];
        const selected = (saved.answers[questionId] || []).slice().sort();
        const expected = question.correctOptionIds.slice().sort();
        return total + (selected.length === expected.length
          && selected.every((id, index) => id === expected[index]) ? 1 : 0);
      }, 0);
      const item = document.createElement("article");
      item.className = "history-item";
      const details = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = new Date(saved.submittedAt).toLocaleString("vi-VN");
      const summary = document.createElement("p");
      summary.textContent = correct + " / " + saved.questionIds.length + " câu đúng";
      details.append(title, summary);
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button-secondary";
      button.textContent = "Xem lại";
      button.addEventListener("click", () => openHistoryAttempt(saved.id));
      item.append(details, button);
      elements.historyList.append(item);
    });
  }

  function exportHistory() {
    if (!historyData.attempts.length) return;
    const file = {
      format: HISTORY_FORMAT,
      version: HISTORY_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      history: historyData,
    };
    const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "pmp-test-history-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showMessage("Đã xuất " + historyData.attempts.length + " bài thi. Hãy chuyển tệp JSON sang thiết bị khác.");
  }

  function importHistoryFile(file) {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      showMessage("Tệp vượt quá giới hạn 10 MB.");
      elements.historyFileInput.value = "";
      return;
    }
    file.text().then((text) => {
      let payload;
      try {
        payload = JSON.parse(text);
      } catch (error) {
        throw new Error("Tệp không phải JSON hợp lệ.");
      }
      if (!isPlainObject(payload) || payload.format !== HISTORY_FORMAT
          || payload.version !== HISTORY_SCHEMA_VERSION) {
        throw new Error("Đây không phải tệp lịch sử PMP được hỗ trợ.");
      }
      const imported = validateHistoryData(payload.history);
      const nextHistory = JSON.parse(JSON.stringify(historyData));
      const existingIds = new Set(nextHistory.attempts.map((saved) => saved.id));
      let added = 0;
      imported.attempts.forEach((saved) => {
        if (existingIds.has(saved.id)) return;
        nextHistory.attempts.push(JSON.parse(JSON.stringify(saved)));
        existingIds.add(saved.id);
        saved.questionIds.forEach((questionId) => {
          const key = snapshotKey(saved.bankVersion, questionId);
          nextHistory.questionSnapshots[key] = JSON.parse(JSON.stringify(imported.questionSnapshots[key]));
        });
        added += 1;
      });
      if (!added) {
        showMessage("Không có bài thi mới để nhập; các bài trong tệp đã có trong lịch sử.");
        return;
      }
      const mergedHistory = trimHistory(nextHistory);
      const retainedAdded = mergedHistory.attempts.filter((saved) => !existingIds.has(saved.id)).length;
      if (!retainedAdded) {
        showMessage("Tệp không có bài mới nằm trong 20 bài gần nhất; lịch sử không thay đổi.");
        return;
      }
      if (persistHistory(mergedHistory)) {
        showMessage("Đã nhập " + retainedAdded + " bài thi mới. Lịch sử giữ tối đa "
          + MAX_HISTORY_ATTEMPTS + " bài gần nhất.");
      }
    }).catch((error) => {
      showMessage("Không thể nhập lịch sử: " + error.message);
    }).finally(() => {
      elements.historyFileInput.value = "";
    });
  }

  function persistAttempt() {
    if (!attempt || historyReview) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(attempt));
    } catch (error) {
      showMessage("Không thể lưu tiến độ trên trình duyệt này. Bài làm vẫn mở trong phiên hiện tại. Chi tiết: " + error.message);
    }
  }

  function readSavedAttempt() {
    let raw;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      showMessage("Không thể đọc tiến độ đã lưu từ trình duyệt. Bạn vẫn có thể bắt đầu bài mới. Chi tiết: " + error.message);
      return null;
    }
    if (!raw) return null;

    try {
      const saved = JSON.parse(raw);
      const idsExist = saved && Array.isArray(saved.questionIds)
        && saved.questionIds.length > 0
        && new Set(saved.questionIds).size === saved.questionIds.length
        && saved.questionIds.every((id) => eligibleQuestions.some((question) => question.id === id));
      const answersValid = saved && saved.answers && typeof saved.answers === "object"
        && saved.questionIds.every((id) => {
          const question = eligibleQuestions.find((item) => item.id === id);
          const selected = saved.answers[id];
          return Array.isArray(selected)
            && new Set(selected).size === selected.length
            && selected.every((optionId) => question.options.some((option) => option.id === optionId));
        });
      const timerValid = saved && (saved.durationSeconds === null
        || (Number.isFinite(saved.durationSeconds) && saved.durationSeconds > 0));
      if (!idsExist || !answersValid || !Number.isInteger(saved.currentIndex)
          || saved.currentIndex < 0 || saved.currentIndex >= saved.questionIds.length
          || !Array.isArray(saved.flaggedIds)
          || !saved.flaggedIds.every((id) => saved.questionIds.includes(id))
          || !Number.isFinite(saved.startedAt) || !timerValid
          || typeof saved.submitted !== "boolean") {
        throw new Error("Dữ liệu bài làm không đúng định dạng.");
      }
      saved.id = typeof saved.id === "string" && saved.id ? saved.id : makeAttemptId();
      saved.bankVersion = typeof saved.bankVersion === "string" && saved.bankVersion
        ? saved.bankVersion
        : bankVersion;
      if (saved.submitted && !Number.isFinite(saved.submittedAt)) saved.submittedAt = Date.now();
      return saved;
    } catch (error) {
      showMessage("Không thể khôi phục bài làm đã lưu: " + error.message + " Hãy xóa dữ liệu trang web này nếu muốn bắt đầu lại.");
      return null;
    }
  }

  function getAttemptQuestion(id) {
    if (historyReview && attempt) {
      return historyData.questionSnapshots[snapshotKey(attempt.bankVersion, id)] || null;
    }
    return eligibleQuestions.find((question) => question.id === id) || null;
  }

  function getCurrentQuestion() {
    if (!attempt) return null;
    const id = attempt.questionIds[attempt.currentIndex];
    return getAttemptQuestion(id);
  }

  function selectedIds(question) {
    const selected = attempt.answers[question.id] || [];
    return selected.filter((id) => question.options.some((option) => option.id === id));
  }

  function isCorrect(question) {
    const selected = selectedIds(question).slice().sort();
    const correct = question.correctOptionIds.slice().sort();
    return selected.length === correct.length
      && selected.every((optionId, index) => optionId === correct[index]);
  }

  function score() {
    return attempt.questionIds.reduce((total, id) => {
      const question = getAttemptQuestion(id);
      return total + (question && isCorrect(question) ? 1 : 0);
    }, 0);
  }

  function answeredCount() {
    return attempt.questionIds.filter((id) => (attempt.answers[id] || []).length > 0).length;
  }

  function formatTime(totalSeconds) {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":");
  }

  function remainingSeconds() {
    if (attempt.durationSeconds === null) return null;
    return Math.max(0, attempt.durationSeconds - Math.floor((Date.now() - attempt.startedAt) / 1000));
  }

  function updateTimer() {
    if (historyReview || (attempt && attempt.submitted)) {
      elements.timerCard.querySelector(".timer-label").textContent = "TRẠNG THÁI BÀI THI";
      elements.timer.textContent = "Đã nộp bài";
      elements.timerCard.classList.remove("is-low");
      return;
    }
    elements.timerCard.querySelector(".timer-label").textContent = "THỜI GIAN CÒN LẠI";
    const remaining = remainingSeconds();
    if (remaining === null) {
      elements.timer.textContent = "Không giới hạn";
      elements.timerCard.classList.remove("is-low");
      return;
    }
    elements.timer.textContent = formatTime(remaining);
    elements.timerCard.classList.toggle("is-low", remaining <= 300);
    if (remaining === 0 && !attempt.submitted) submitAttempt(true);
  }

  function startTimer() {
    if (timerInterval) window.clearInterval(timerInterval);
    updateTimer();
    if (!attempt.submitted && attempt.durationSeconds !== null) {
      timerInterval = window.setInterval(updateTimer, 1000);
    }
  }

  function buildPalette() {
    elements.palette.replaceChildren();
    attempt.questionIds.forEach((questionId, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "palette-button";
      button.textContent = String(index + 1);
      button.setAttribute("aria-label", "Câu " + (index + 1));
      button.addEventListener("click", () => {
        attempt.currentIndex = index;
        persistAttempt();
        renderQuestion();
      });
      elements.palette.append(button);
    });
  }

  function renderPalette() {
    const buttons = elements.palette.querySelectorAll(".palette-button");
    let correct = 0;
    buttons.forEach((button, index) => {
      const question = getAttemptQuestion(attempt.questionIds[index]);
      const answered = (attempt.answers[attempt.questionIds[index]] || []).length > 0;
      const flagged = attempt.flaggedIds.includes(attempt.questionIds[index]);
      button.className = "palette-button";
      button.classList.toggle("is-current", index === attempt.currentIndex);
      if (attempt.submitted && question) {
        const right = isCorrect(question);
        button.classList.toggle(right ? "is-correct" : "is-incorrect", true);
        if (right) correct += 1;
      } else {
        button.classList.toggle("is-answered", answered);
        button.classList.toggle("is-flagged", flagged);
      }
    });

    if (attempt.submitted) {
      elements.paletteSummary.textContent = correct + " / " + attempt.questionIds.length + " câu đúng";
      elements.paletteTitle.textContent = "Kết quả";
    } else {
      elements.paletteSummary.textContent = answeredCount() + " / " + attempt.questionIds.length + " đã trả lời";
      elements.paletteTitle.textContent = "Câu hỏi";
    }
  }

  function renderResultBanner() {
    if (!attempt.submitted) {
      elements.resultBanner.hidden = true;
      return;
    }
    const total = attempt.questionIds.length;
    const correct = score();
    const percent = ((correct / total) * 100).toFixed(1).replace(/\.0$/, "");
    elements.resultBanner.replaceChildren();
    const summary = document.createElement("div");
    const heading = document.createElement("strong");
    heading.textContent = "Bài thi đã hoàn tất";
    const detail = document.createElement("p");
    detail.textContent = correct + " / " + total + " câu đúng · " + (total - correct) + " câu cần xem lại";
    summary.append(heading, detail);
    const result = document.createElement("span");
    result.className = "result-score";
    result.textContent = percent + "%";
    elements.resultBanner.append(summary, result);
    elements.resultBanner.hidden = false;
  }

  function renderQuestion(focusOptionId) {
    const question = getCurrentQuestion();
    if (!question) {
      showMessage("Không tìm thấy câu hỏi hiện tại trong ngân hàng. Tải lại trang và kiểm tra dữ liệu.");
      return;
    }

    const index = attempt.currentIndex;
    const total = attempt.questionIds.length;
    const selected = selectedIds(question);
    const flagged = attempt.flaggedIds.includes(question.id);
    elements.position.textContent = "QUESTION " + String(index + 1).padStart(2, "0") + " / " + String(total).padStart(2, "0");
    elements.progressFill.style.width = Math.round(((index + 1) / total) * 100) + "%";
    elements.progress.setAttribute("aria-valuenow", String(Math.round(((index + 1) / total) * 100)));
    elements.questionText.textContent = question.question;
    elements.selectionHint.textContent = question.correctOptionIds.length > 1
      ? "Chọn tất cả đáp án đúng."
      : "Chọn một đáp án.";
    elements.flagButton.setAttribute("aria-pressed", String(flagged));
    elements.flagButton.disabled = attempt.submitted;
    elements.flagLabel.textContent = flagged ? "Đã đánh dấu" : "Đánh dấu";
    elements.answerList.replaceChildren();

    question.options.forEach((option) => {
      const label = document.createElement("label");
      label.className = "answer-option";
      if (selected.includes(option.id)) label.classList.add("is-selected");
      const input = document.createElement("input");
      input.type = question.correctOptionIds.length > 1 ? "checkbox" : "radio";
      input.name = "answer-" + question.id;
      input.value = option.id;
      input.checked = selected.includes(option.id);
      input.disabled = attempt.submitted;
      input.addEventListener("change", () => {
        if (input.type === "radio") {
          attempt.answers[question.id] = [option.id];
        } else {
          const current = new Set(attempt.answers[question.id] || []);
          if (input.checked) current.add(option.id);
          else current.delete(option.id);
          attempt.answers[question.id] = Array.from(current);
        }
        persistAttempt();
        renderQuestion(option.id);
      });
      const text = document.createElement("span");
      text.textContent = option.text;
      label.append(input, text);

      if (attempt.submitted) {
        const selectedOption = selected.includes(option.id);
        const correctOption = question.correctOptionIds.includes(option.id);
        label.classList.toggle("is-correct", correctOption);
        label.classList.toggle("is-incorrect", selectedOption && !correctOption);
      }
      elements.answerList.append(label);
    });
    if (focusOptionId) {
      const focusedOption = Array.from(elements.answerList.querySelectorAll("input"))
        .find((input) => input.value === focusOptionId);
      if (focusedOption) focusedOption.focus();
    }

    elements.previousButton.disabled = index === 0;
    elements.nextButton.disabled = index === total - 1;
    elements.answerStatus.textContent = attempt.submitted
      ? (isCorrect(question) ? "Đáp án của bạn chính xác" : "Cần xem lại câu này")
      : (selected.length ? "Đã trả lời" : "Chưa trả lời");
    elements.reviewDetails.hidden = !attempt.submitted;
    elements.finishReviewButton.hidden = !attempt.submitted;
    if (attempt.submitted) {
      const right = isCorrect(question);
      elements.answerResult.className = "answer-result " + (right ? "is-correct" : "is-incorrect");
      elements.answerResult.textContent = right
        ? "Chính xác — bạn đã chọn đủ và chỉ chọn các đáp án đúng."
        : "Chưa chính xác. Đáp án đúng: " + question.correctOptionIds.join(", ") + ".";
      elements.explanationBlock.hidden = !question.explanation;
      elements.explanationText.textContent = question.explanation;
      elements.tipBlock.hidden = !question.tip;
      elements.tipText.textContent = question.tip;
    }
    renderPalette();
    renderResultBanner();
  }

  function showExam() {
    elements.setupScreen.hidden = true;
    elements.examScreen.hidden = false;
    elements.examTitle.textContent = attempt.submitted ? "Xem lại bài thi" : "Đang làm bài";
    elements.submitButton.hidden = attempt.submitted;
    elements.examScreen.scrollIntoView({ behavior: "smooth", block: "start" });
    buildPalette();
    renderQuestion();
    startTimer();
  }

  function shuffle(items) {
    const result = items.slice();
    for (let index = result.length - 1; index > 0; index -= 1) {
      const other = Math.floor(Math.random() * (index + 1));
      [result[index], result[other]] = [result[other], result[index]];
    }
    return result;
  }

  function beginAttempt() {
    const requestedCount = elements.questionCount.value === "all"
      ? eligibleQuestions.length
      : Number(elements.questionCount.value);
    const durationSeconds = elements.duration.value === "unlimited"
      ? null
      : Number(elements.duration.value) * 60;
    const selectedQuestions = shuffle(eligibleQuestions).slice(0, requestedCount);
    attempt = {
      id: makeAttemptId(),
      bankVersion,
      questionIds: selectedQuestions.map((question) => question.id),
      currentIndex: 0,
      answers: Object.fromEntries(selectedQuestions.map((question) => [question.id, []])),
      flaggedIds: [],
      startedAt: Date.now(),
      durationSeconds,
      submitted: false,
    };
    historyReview = false;
    persistAttempt();
    showExam();
  }

  function submitAttempt(timeExpired) {
    if (!attempt || attempt.submitted) return;
    const unanswered = attempt.questionIds.length - answeredCount();
    if (!timeExpired && !window.confirm(
      unanswered
        ? "Bạn còn " + unanswered + " câu chưa trả lời. Nộp bài ngay?"
        : "Bạn chắc chắn muốn nộp bài?"
    )) return;
    attempt.submitted = true;
    attempt.submittedAt = Date.now();
    elements.examTitle.textContent = "Xem lại bài thi";
    elements.submitButton.hidden = true;
    persistAttempt();
    if (timerInterval) window.clearInterval(timerInterval);
    updateTimer();
    renderQuestion();
    if (timeExpired) {
      showMessage("Đã hết giờ. Bài thi được tự động nộp.");
    }
    saveCompletedAttempt(attempt);
  }

  function useSavedAttempt(saved) {
    attempt = saved;
    historyReview = false;
    if (!attempt.submitted && attempt.durationSeconds !== null && remainingSeconds() === 0) {
      attempt.submitted = true;
      attempt.submittedAt = Date.now();
      persistAttempt();
      showMessage("Thời gian bài thi đã hết trong lúc bạn rời trang. Bài thi được tự động nộp.");
    }
    if (attempt.submitted) {
      saveCompletedAttempt(attempt);
      if (historyData.attempts.some((saved) => saved.id === attempt.id)) {
        openHistoryAttempt(attempt.id);
      } else {
        showExam();
      }
      return;
    }
    showExam();
  }

  function openHistoryAttempt(id) {
    const saved = historyData.attempts.find((item) => item.id === id);
    if (!saved) {
      showMessage("Không tìm thấy bài thi này trong lịch sử.");
      return;
    }
    if (timerInterval) window.clearInterval(timerInterval);
    attempt = JSON.parse(JSON.stringify(saved));
    historyReview = true;
    showExam();
  }

  function updateResumeButton(saved) {
    elements.resumeButton.hidden = !saved;
    if (saved) {
      elements.resumeButton.textContent = saved.submitted ? "Xem lại kết quả gần nhất" : "Tiếp tục bài đang làm";
    }
  }

  function updateCountOptions() {
    Array.from(elements.questionCount.options).forEach((option) => {
      if (option.value === "all") {
        option.textContent = "Luyện đề tất cả " + eligibleQuestions.length + " câu";
        return;
      }
      const count = Number(option.value);
      option.disabled = count > eligibleQuestions.length;
    });
  }

  function updatePracticeSelection() {
    const studyMode = elements.questionCount.value === "all";
    if (studyMode && previousQuestionCount !== "all") {
      mockDuration = elements.duration.value;
    } else if (!studyMode && previousQuestionCount === "all") {
      elements.duration.value = mockDuration;
    }
    if (studyMode) elements.duration.value = "unlimited";
    elements.duration.disabled = studyMode;
    elements.startButton.firstChild.textContent = studyMode
      ? "Bắt đầu luyện đề "
      : "Bắt đầu bài thi ";
    previousQuestionCount = elements.questionCount.value;
  }

  async function initialize() {
    try {
      const response = await fetch("data/questions.json", { cache: "no-store" });
      if (!response.ok) throw new Error("HTTP " + response.status + " khi tải data/questions.json.");
      const payload = await response.json();
      if (!payload || payload.schemaVersion !== 1 || !Array.isArray(payload.questions)) {
        throw new Error("Định dạng ngân hàng câu hỏi không hợp lệ.");
      }
      questions = payload.questions;
      eligibleQuestions = questions.filter((question) => question.eligible
        && question.id && question.question
        && Array.isArray(question.options) && question.options.length
        && Array.isArray(question.correctOptionIds) && question.correctOptionIds.length);
      if (!eligibleQuestions.length) throw new Error("Không có câu hỏi hợp lệ để làm bài.");
      if (eligibleQuestions.length !== payload.summary.eligibleQuestions) {
        throw new Error("Số câu hợp lệ không khớp với thông tin tổng hợp trong dữ liệu.");
      }
      bankVersion = fingerprintQuestionBank(eligibleQuestions);
      elements.bankSummary.textContent = eligibleQuestions.length
        + " câu hỏi sẵn sàng · " + payload.summary.multipleAnswerQuestions
        + " câu nhiều đáp án · dữ liệu được kiểm tra từ workbook.";
      elements.startButton.disabled = false;
      updateCountOptions();
      updatePracticeSelection();
      historyData = readHistory();
      const saved = readSavedAttempt();
      if (saved && saved.submitted) {
        persistAttempt();
        saveCompletedAttempt(saved);
      }
      renderHistoryList();
      updateResumeButton(saved);
    } catch (error) {
      showMessage("Không thể tải ngân hàng câu hỏi. Hãy chạy ứng dụng qua máy chủ web và kiểm tra data/questions.json. Chi tiết: " + error.message);
      elements.bankSummary.textContent = "Ngân hàng câu hỏi chưa sẵn sàng.";
      elements.startButton.disabled = true;
    }
  }

  elements.setupForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (elements.questionCount.value === "all") {
      document.dispatchEvent(new Event("pmp:start-study"));
      return;
    }
    const saved = readSavedAttempt();
    if (saved && !saved.submitted
        && !window.confirm("Bắt đầu bài mới sẽ ghi đè tiến độ hiện tại. Tiếp tục?")) return;
    beginAttempt();
  });
  elements.questionCount.addEventListener("change", updatePracticeSelection);
  elements.duration.addEventListener("change", () => {
    if (elements.questionCount.value !== "all") {
      mockDuration = elements.duration.value;
    }
  });
  elements.resumeButton.addEventListener("click", () => {
    const saved = readSavedAttempt();
    if (saved) useSavedAttempt(saved);
  });
  elements.exportHistoryButton.addEventListener("click", exportHistory);
  elements.importHistoryButton.addEventListener("click", () => {
    elements.historyFileInput.click();
  });
  elements.historyFileInput.addEventListener("change", () => {
    importHistoryFile(elements.historyFileInput.files[0]);
  });
  elements.submitButton.addEventListener("click", () => submitAttempt(false));
  elements.previousButton.addEventListener("click", () => {
    if (!attempt || attempt.currentIndex === 0) return;
    attempt.currentIndex -= 1;
    persistAttempt();
    renderQuestion();
  });
  elements.nextButton.addEventListener("click", () => {
    if (!attempt || attempt.currentIndex >= attempt.questionIds.length - 1) return;
    attempt.currentIndex += 1;
    persistAttempt();
    renderQuestion();
  });
  elements.flagButton.addEventListener("click", () => {
    if (!attempt || attempt.submitted) return;
    const questionId = getCurrentQuestion().id;
    const flagged = new Set(attempt.flaggedIds);
    if (flagged.has(questionId)) flagged.delete(questionId);
    else flagged.add(questionId);
    attempt.flaggedIds = Array.from(flagged);
    persistAttempt();
    renderQuestion();
  });
  elements.finishReviewButton.addEventListener("click", () => {
    if (attempt && attempt.submitted) {
      historyReview = false;
      elements.examScreen.hidden = true;
      elements.setupScreen.hidden = false;
      updateResumeButton(readSavedAttempt());
      clearMessage();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  });

  initialize();
})();
