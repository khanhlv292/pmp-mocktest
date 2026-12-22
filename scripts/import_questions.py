#!/usr/bin/env python3
"""Convert the supplied Excel question bank to validated JSON using stdlib only."""

import argparse
from collections import Counter
import json
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path, PurePosixPath
from typing import Dict, List


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = ROOT / "L&D_PMP_Exam Topics_1-360_Trainee.xlsx"
DEFAULT_OUTPUT = ROOT / "data" / "questions.json"
MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
DOC_REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PKG_REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships"
OPTION_COLUMNS = ("Answer A", "Answer B", "Answer C", "Answer D", "Answer E")
OPTION_IDS = ("A", "B", "C", "D", "E")


def _column_index(cell_reference: str) -> int:
    letters = re.match(r"[A-Z]+", cell_reference)
    if not letters:
        raise ValueError("Invalid Excel cell reference: {!r}".format(cell_reference))
    result = 0
    for letter in letters.group(0):
        result = result * 26 + ord(letter) - ord("A") + 1
    return result - 1


def _read_shared_strings(archive: zipfile.ZipFile) -> List[str]:
    if "xl/sharedStrings.xml" not in archive.namelist():
        return []
    root = ET.fromstring(archive.read("xl/sharedStrings.xml"))
    return [
        "".join(text.text or "" for text in item.findall(".//{{{}}}t".format(MAIN_NS)))
        for item in root.findall("{{{}}}si".format(MAIN_NS))
    ]


def _worksheet_path(archive: zipfile.ZipFile) -> str:
    workbook = ET.fromstring(archive.read("xl/workbook.xml"))
    sheets = workbook.findall(".//{{{}}}sheet".format(MAIN_NS))
    if not sheets:
        raise ValueError("Workbook does not contain a worksheet.")

    relationship_id = sheets[0].attrib.get("{{{}}}id".format(DOC_REL_NS))
    relationships = ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
    target = next(
        (
            relationship.attrib["Target"]
            for relationship in relationships.findall(
                "{{{}}}Relationship".format(PKG_REL_NS)
            )
            if relationship.attrib.get("Id") == relationship_id
        ),
        None,
    )
    if not target:
        raise ValueError("Could not resolve the first worksheet in the workbook.")

    if target.startswith("/"):
        return target.lstrip("/")
    return str(PurePosixPath("xl") / target)


def _cell_value(cell: ET.Element, shared_strings: List[str]) -> str:
    inline = cell.find("{{{}}}is".format(MAIN_NS))
    if inline is not None:
        return "".join(
            text.text or ""
            for text in inline.findall(".//{{{}}}t".format(MAIN_NS))
        )

    value = cell.find("{{{}}}v".format(MAIN_NS))
    if value is None or value.text is None:
        return ""
    if cell.attrib.get("t") == "s":
        index = int(value.text)
        if index < 0 or index >= len(shared_strings):
            raise ValueError("Shared string index is out of range: {}".format(index))
        return shared_strings[index]
    return value.text


def _read_rows(source: Path) -> List[Dict[str, str]]:
    try:
        archive = zipfile.ZipFile(str(source))
    except (OSError, zipfile.BadZipFile) as error:
        raise ValueError("Cannot open Excel workbook {}: {}".format(source, error))

    with archive:
        shared_strings = _read_shared_strings(archive)
        worksheet = ET.fromstring(archive.read(_worksheet_path(archive)))
        sheet_data = worksheet.find(".//{{{}}}sheetData".format(MAIN_NS))
        if sheet_data is None:
            raise ValueError("First worksheet does not contain sheet data.")

        matrix = []
        for row in sheet_data.findall("{{{}}}row".format(MAIN_NS)):
            cells = {}
            for cell in row.findall("{{{}}}c".format(MAIN_NS)):
                column = _column_index(cell.attrib.get("r", ""))
                cells[column] = _cell_value(cell, shared_strings)
            matrix.append((int(row.attrib.get("r", "0")), cells))

    if not matrix:
        raise ValueError("First worksheet is empty.")
    header_row_number, header_cells = matrix[0]
    headers = {
        value.strip(): index for index, value in header_cells.items() if value.strip()
    }
    required = ("Question No.", "Question Description", "Answer")
    missing = [name for name in required if name not in headers]
    if missing:
        raise ValueError(
            "Worksheet header row {} is missing: {}".format(
                header_row_number, ", ".join(missing)
            )
        )

    result = []
    for row_number, cells in matrix[1:]:
        record = {
            header: cells.get(index, "")
            for header, index in headers.items()
        }
        if any(value.strip() for value in record.values()):
            record["_sourceRow"] = str(row_number)
            result.append(record)
    return result


def normalize_answer_key(value: str) -> List[str]:
    return [part.strip().upper() for part in value.split(",") if part.strip()]


def parse_question(row: Dict[str, str], source_row: int) -> Dict[str, object]:
    question_id = row.get("Question No.", "").strip() or "row-{}".format(source_row)
    options = []
    for option_id, column in zip(OPTION_IDS, OPTION_COLUMNS):
        raw_text = row.get(column, "").strip()
        if not raw_text:
            continue
        text = re.sub(r"^\s*{}\s*[.)]\s*".format(option_id), "", raw_text, count=1)
        options.append({"id": option_id, "text": text})

    answer_value = row.get("Answer", "").strip()
    correct_ids = normalize_answer_key(answer_value)
    issues = []
    if not row.get("Question No.", "").strip():
        issues.append("Missing question identifier.")
    if not row.get("Question Description", "").strip():
        issues.append("Missing question text.")
    if not options:
        issues.append("No answer choices.")
    if not correct_ids:
        issues.append("Missing answer key.")
    if len(correct_ids) != len(set(correct_ids)):
        issues.append("Answer key contains duplicate choices.")
    option_ids = {option["id"] for option in options}
    invalid_ids = [answer_id for answer_id in correct_ids if answer_id not in option_ids]
    if invalid_ids:
        issues.append("Answer key references unavailable choices: {}.".format(
            ", ".join(invalid_ids)
        ))

    return {
        "id": question_id,
        "sourceRow": source_row,
        "question": row.get("Question Description", "").strip(),
        "options": options,
        "correctOptionIds": correct_ids,
        "explanation": row.get("Vấn đề thật sự", "").strip(),
        "tip": row.get("Tips", "").strip(),
        "eligible": not issues,
        "issues": issues,
    }


def flag_duplicate_ids(questions: List[Dict[str, object]]) -> None:
    counts = Counter(question["id"] for question in questions)
    for question in questions:
        if counts[question["id"]] > 1:
            question["eligible"] = False
            question["issues"].append("Duplicate question identifier.")


def build_payload(source: Path) -> Dict[str, object]:
    rows = _read_rows(source)
    questions = [
        parse_question(row, int(row["_sourceRow"]))
        for row in rows
    ]
    flag_duplicate_ids(questions)

    eligible = [question for question in questions if question["eligible"]]
    excluded = [question for question in questions if not question["eligible"]]
    question_numbers = []
    for question in questions:
        match = re.search(r"#(\d+)$", str(question["id"]))
        if match:
            question_numbers.append(int(match.group(1)))
    gaps = []
    if question_numbers:
        gaps = sorted(set(range(min(question_numbers), max(question_numbers) + 1)) -
                      set(question_numbers))

    return {
        "schemaVersion": 1,
        "source": source.name,
        "summary": {
            "totalRows": len(questions),
            "eligibleQuestions": len(eligible),
            "excludedQuestions": len(excluded),
            "multipleAnswerQuestions": sum(
                1 for question in eligible
                if len(question["correctOptionIds"]) > 1
            ),
            "fiveOptionQuestions": sum(
                1 for question in eligible if len(question["options"]) == 5
            ),
            "missingQuestionNumbers": gaps,
        },
        "questions": questions,
    }


def main(argv: List[str] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    arguments = parser.parse_args(argv)

    try:
        payload = build_payload(arguments.source)
        arguments.output.parent.mkdir(parents=True, exist_ok=True)
        with arguments.output.open("w", encoding="utf-8") as output_file:
            json.dump(payload, output_file, ensure_ascii=False, indent=2)
            output_file.write("\n")
    except (OSError, KeyError, ValueError, ET.ParseError, zipfile.BadZipFile) as error:
        print("Import failed: {}".format(error), file=sys.stderr)
        return 1

    summary = payload["summary"]
    print("Imported {} rows: {} eligible, {} excluded.".format(
        summary["totalRows"],
        summary["eligibleQuestions"],
        summary["excludedQuestions"],
    ))
    print("Multiple-answer: {}; five-choice: {}; question-number gaps: {}.".format(
        summary["multipleAnswerQuestions"],
        summary["fiveOptionQuestions"],
        summary["missingQuestionNumbers"],
    ))
    for question in payload["questions"]:
        if not question["eligible"]:
            print(
                "Excluded {} (source row {}): {}".format(
                    question["id"],
                    question["sourceRow"],
                    "; ".join(question["issues"]),
                ),
                file=sys.stderr,
            )
    print("Wrote {}".format(arguments.output))
    return 0


if __name__ == "__main__":
    sys.exit(main())
