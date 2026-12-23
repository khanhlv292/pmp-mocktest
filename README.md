# PMP Mock Test

## Project goal

Help PMP learners practice with the supplied question bank, complete timed or
untimed mock exams, or work through all 359 questions at their own pace with
immediate feedback, explanations, and tips.

## Objectives and acceptance criteria

1. Import the supplied Excel workbook reproducibly without third-party Python
   packages, preserve the question text, all available answer choices, answer
   keys, explanations, and tips.
2. Make data quality visible. Never silently guess a correct answer or present
   an invalid row as a test question.
3. Let a learner choose the exam length and timer, answer and revisit questions,
   flag questions, and submit early or when time expires.
4. Save an in-progress attempt in the same browser and restore it after reload.
5. Keep the 20 most recent completed attempts, reopen their result review, and
   export/import history as JSON for manual transfer between browsers.
6. Show the score and answer review after submission, including the correct
   answer, explanation, and tip. Multiple-answer questions require an exact
   match to receive credit; no partial credit is awarded.
7. Support keyboard use and narrow screens, and show actionable errors when
   question data or local progress cannot be loaded or saved.
8. Verify the import and core exam flows with focused automated tests and a
   browser acceptance run.
9. Keep “Luyện đề” independent from mock exams, save separate resumable attempts,
   and preserve completed runs when a learner starts over.

## Scope and assumptions

This MVP is a local, single-user practice tool. It has no accounts, server-side
storage, content-management interface, or exam proctoring. Answers are shipped
to the browser with the question bank, so this is not suitable for a secure or
proctored exam. In-progress work and the 20 most recent completed attempts stay
in browser `localStorage` on that device. Completed history can be exported to
and imported from a JSON file; it is not synchronized automatically.

The workbook contains 359 populated question rows. The importer keeps every
row in its JSON output and marks invalid rows as ineligible rather than
discarding or silently repairing them. All 359 rows currently have a confirmed
answer key; the missing key for Question #260 was confirmed as D and recorded
in the workbook. The workbook also contains non-sequential question numbers,
multiple-answer questions, and questions with five answer choices; these are
supported.

## Delivery plan

| Task | Deliverable | Acceptance check |
| --- | --- | --- |
| Define goal and objectives | This document | Goal, scope, risks, and measurable acceptance criteria are explicit |
| Build question import and validation | `scripts/import_questions.py`, `data/questions.json`, importer tests | Parse workbook rows, normalize 4/5 choices and multi-answer keys, flag invalid/duplicate rows, and report totals |
| Build exam setup and question flow | `index.html`, `app.js`, `styles.css` | Configure question count and time; randomize questions; navigate, answer, and flag questions |
| Build persistence, scoring, and review | `app.js` | Autosave and restore; submit early or at timeout; apply exact-match scoring; show answer, explanation, and tip |
| Build self-paced study mode | `study.js`, `index.html`, `styles.css` | Work through all 359 questions in order; submit each answer for immediate feedback; resume progress and keep separate repeat attempts |
| Add local test history and transfer | `index.html`, `app.js`, `styles.css` | Keep 20 completed attempts; reopen exact question snapshots; merge validated JSON imports and export for manual device transfer |
| Verify acceptance criteria | Python tests and browser run | Automated importer/data checks pass; browser verifies answer, flag, resume, timeout, scoring, review, keyboard, and mobile flows |
| Independent audit and adjustment | Separate review against this goal and criteria | Record findings, fix material issues, and document accepted residual limitations |

Tasks are sequential because app behavior depends on the normalized question
format, and the audit depends on a tested implementation.

## Luyện đề

“Luyện đề tất cả 359 câu” is a separate, untimed flow from “Thi thử - Mock Test”.
Selecting it from the question-count control starts this flow and sets the
duration control to “Không giới hạn”. It presents all 359 questions in bank order,
requires an answer submission before showing
correctness, explanation, and tip, and saves progress after selections,
submissions, and navigation. In-progress attempts can be resumed; starting
another attempt keeps prior progress, and completed attempts remain available
for review. Up to 20 completed study attempts are retained locally alongside
any in-progress attempts. Study progress uses its own browser storage key and
does not overwrite mock-test attempts.

## Test history and transfer

The setup screen lists the 20 most recent completed attempts. Each saved attempt
includes the answers and a deduplicated snapshot of its question content so
review remains accurate even if the question bank later changes. Use **Xuất
lịch sử** to download a JSON file on one device, transfer it, then use **Nhập
lịch sử** on the other device. Imports are validated and merged by attempt ID;
duplicate attempts are skipped. The newest 20 are retained after a merge.
Incomplete attempts are not included in the export. Keep the JSON file private:
it contains selected answers and results.

## Independent audit

The independent review found no significant implementation issues and no
changes were needed. The importer tests and regenerated workbook data passed;
browser acceptance covered navigation, answer selection (including multi-answer
and five-choice questions), flagging, reload/resume, timed expiry, scoring,
review, keyboard interaction, and a 375px mobile viewport.

The browser checks were run interactively and are not yet a repeatable,
automated browser-test suite. Answers are also present in the client-side data,
which is acceptable for this local practice MVP but remains unsuitable for
proctored exams. These are documented limitations, not blockers to the stated
practice goal.

## Run locally

From the project directory:

```sh
python3 scripts/import_questions.py
python3 -m http.server 8000
```

Open <http://localhost:8000>. To run the importer tests:

```sh
python3 -m unittest discover -s tests -v
```

On Windows, double-click `start-server.bat` (or run it from Command Prompt).
It uses the Python launcher (`py -3`) or falls back to `python`, opens the app
at <http://127.0.0.1:8000>, and keeps the server console open. Press Ctrl+C in
that console to stop the server. Python 3 must be installed and available on
PATH.

On macOS, double-click the executable `start-server.command`. It starts the
local server, waits until it is ready, and opens Safari at
<http://127.0.0.1:8000>. Keep the Terminal window open and press Control+C to
stop the server. Python 3 is required. If macOS blocks the file on first use,
right-click it, choose Open, and confirm.

The workbook remains the source of truth. Re-run the importer after updating
it, then review the printed validation summary before publishing.
