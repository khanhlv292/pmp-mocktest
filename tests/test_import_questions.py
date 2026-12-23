import tempfile
import unittest
import zipfile
from pathlib import Path

from scripts.import_questions import (
    build_payload,
    flag_duplicate_ids,
    normalize_answer_key,
    parse_question,
)


ROOT = Path(__file__).resolve().parents[1]
WORKBOOK = ROOT / "L&D_PMP_Exam Topics_1-360_Trainee.xlsx"


class QuestionImportTests(unittest.TestCase):
    def test_normalizes_multiple_answer_keys(self):
        self.assertEqual(normalize_answer_key("B, E"), ["B", "E"])

    def test_supports_multiple_answers_and_five_choices(self):
        row = {
            "Question No.": "Question #5",
            "Question Description": "Question text",
            "Answer A": "A. First",
            "Answer B": "B. Second",
            "Answer C": "C. Third",
            "Answer D": "D. Fourth",
            "Answer E": "E. Fifth",
            "Answer": "A, E",
            "Vấn đề thật sự": "Explanation",
            "Tips": "Tip",
        }
        question = parse_question(row, 7)
        self.assertTrue(question["eligible"])
        self.assertEqual(question["correctOptionIds"], ["A", "E"])
        self.assertEqual(len(question["options"]), 5)
        self.assertEqual(question["options"][0]["text"], "First")

    def test_marks_missing_and_unavailable_answer_keys_ineligible(self):
        base = {
            "Question No.": "Question #9",
            "Question Description": "Question text",
            "Answer A": "A. First",
            "Answer": "",
        }
        missing_key = parse_question(base, 12)
        invalid_key = parse_question(dict(base, Answer="B"), 13)
        self.assertFalse(missing_key["eligible"])
        self.assertIn("Missing answer key.", missing_key["issues"])
        self.assertFalse(invalid_key["eligible"])
        self.assertIn(
            "Answer key references unavailable choices: B.",
            invalid_key["issues"],
        )

    def test_excludes_every_row_with_a_duplicate_identifier(self):
        row = {
            "Question No.": "Question #7",
            "Question Description": "Question text",
            "Answer A": "A. First",
            "Answer": "A",
        }
        questions = [parse_question(row, 2), parse_question(row, 3)]
        flag_duplicate_ids(questions)
        self.assertTrue(all(not question["eligible"] for question in questions))
        self.assertTrue(all(
            "Duplicate question identifier." in question["issues"]
            for question in questions
        ))

    def test_workbook_rows_are_preserved_and_quality_is_reported(self):
        payload = build_payload(WORKBOOK)
        self.assertEqual(payload["summary"]["totalRows"], 359)
        self.assertEqual(payload["summary"]["eligibleQuestions"], 359)
        self.assertEqual(payload["summary"]["excludedQuestions"], 0)
        self.assertEqual(payload["summary"]["multipleAnswerQuestions"], 9)
        self.assertEqual(payload["summary"]["fiveOptionQuestions"], 12)
        self.assertEqual(
            payload["summary"]["missingQuestionNumbers"],
            [172, 352, 356],
        )
        question_260 = next(
            question for question in payload["questions"]
            if question["id"] == "Question #260"
        )
        self.assertTrue(question_260["eligible"])
        self.assertEqual(question_260["correctOptionIds"], ["D"])

    def test_invalid_workbook_returns_an_explicit_error(self):
        with tempfile.TemporaryDirectory() as directory:
            invalid = Path(directory) / "invalid.xlsx"
            invalid.write_bytes(b"not an xlsx archive")
            with self.assertRaisesRegex(ValueError, "Cannot open Excel workbook"):
                build_payload(invalid)


if __name__ == "__main__":
    unittest.main()
