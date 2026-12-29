#!/usr/bin/env python3
"""Wyodrębnia pytania i odpowiedzi z pliku DOCX do danych dla strony."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path


W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SOURCE = ROOT / "Pytania na obrone inzynierska.docx"
DEFAULT_OUTPUT = ROOT / "data" / "questions.js"

STAR_RE = re.compile(r"([★]+)\s*$")
PART_RE = re.compile(r"^Część\s+([A-Z])\.\s*(.*)$")

EXPECTED = {
    "questions": 411,
    "subjects": 34,
    "part_counts": {"A": 276, "B": 118, "C": 17},
    "star_counts": {0: 140, 1: 198, 2: 73},
}

TRANSLITERATION = str.maketrans(
    {
        "ą": "a",
        "ć": "c",
        "ę": "e",
        "ł": "l",
        "ń": "n",
        "ó": "o",
        "ś": "s",
        "ź": "z",
        "ż": "z",
        "Ą": "a",
        "Ć": "c",
        "Ę": "e",
        "Ł": "l",
        "Ń": "n",
        "Ó": "o",
        "Ś": "s",
        "Ź": "z",
        "Ż": "z",
    }
)


def paragraph_style(paragraph: ET.Element) -> tuple[str, str]:
    ppr = paragraph.find(W + "pPr")
    if ppr is None:
        return "", ""
    style_el = ppr.find(W + "pStyle")
    style = style_el.get(W + "val", "") if style_el is not None else ""
    num_el = ppr.find(W + "numPr")
    num_id = ""
    if num_el is not None:
        n = num_el.find(W + "numId")
        num_id = n.get(W + "val", "") if n is not None else ""
    return style, num_id


def on_off(rpr: ET.Element | None, tag: str) -> bool:
    if rpr is None:
        return False
    el = rpr.find(W + tag)
    if el is None:
        return False
    return el.get(W + "val") not in {"0", "false", "off"}


def run_properties(run: ET.Element) -> dict[str, bool]:
    rpr = run.find(W + "rPr")
    fonts = rpr.find(W + "rFonts") if rpr is not None else None
    font_names = ""
    if fonts is not None:
        font_names = " ".join(
            value
            for key, value in fonts.attrib.items()
            if key in {W + "ascii", W + "hAnsi", W + "eastAsia", W + "cs"}
        )
    return {
        "bold": on_off(rpr, "b"),
        "italic": on_off(rpr, "i"),
        "code": "Courier" in font_names,
    }


def iter_runs(node: ET.Element):
    for child in node:
        if child.tag == W + "r":
            yield child
        elif child.tag in {
            W + "hyperlink",
            W + "ins",
            W + "smartTag",
            W + "sdt",
            W + "sdtContent",
        }:
            yield from iter_runs(child)


def paragraph_runs(paragraph: ET.Element) -> list[dict]:
    runs: list[dict] = []
    for run in iter_runs(paragraph):
        props = run_properties(run)
        pieces: list[str] = []
        for child in run:
            if child.tag == W + "t":
                pieces.append(child.text or "")
            elif child.tag in {W + "br", W + "cr"}:
                pieces.append("\n")
            elif child.tag == W + "tab":
                pieces.append("\t")
            elif child.tag == W + "noBreakHyphen":
                pieces.append("-")
        text = "".join(pieces).replace("\u00a0", " ").replace("\u200b", "")
        if text:
            runs.append({"text": text, **props})
    return runs


def plain_text(paragraph: ET.Element) -> str:
    return "".join(run["text"] for run in paragraph_runs(paragraph))


def clean_inline_runs(runs: list[dict]) -> list[dict]:
    """Normalizuje białe znaki w prozie, zachowując pogrubienie, kursywę i kod."""
    cleaned: list[dict] = []
    previous_was_space = True

    for run in runs:
        text = re.sub(r"\s+", " ", run["text"])
        if not text:
            continue
        kept: list[str] = []
        for char in text:
            if char == " ":
                if previous_was_space:
                    continue
                previous_was_space = True
                kept.append(char)
            else:
                previous_was_space = False
                kept.append(char)
        if kept:
            cleaned.append({**run, "text": "".join(kept)})

    while cleaned and not cleaned[-1]["text"]:
        cleaned.pop()
    if cleaned:
        cleaned[-1]["text"] = cleaned[-1]["text"].rstrip()
        if not cleaned[-1]["text"]:
            cleaned.pop()
    return cleaned


def raw_code_text(runs: list[dict]) -> str:
    text = "".join(run["text"] for run in runs).replace("\r\n", "\n").replace("\r", "\n")
    return text.strip("\n")


def is_code_paragraph(runs: list[dict], num_id: str) -> bool:
    if num_id in {"1", "4"}:
        return False
    total = sum(len(run["text"].strip()) for run in runs)
    if not total:
        return False
    code = sum(len(run["text"].strip()) for run in runs if run["code"])
    return code / total >= 0.8


def answer_blocks(paragraphs: list[list[dict]], num_ids: list[str]) -> list[dict]:
    blocks: list[dict] = []

    for runs, num_id in zip(paragraphs, num_ids):
        if not any(run["text"].strip() for run in runs):
            continue

        if num_id in {"1", "4"}:
            item = clean_inline_runs(runs)
            if not item:
                continue
            if blocks and blocks[-1]["type"] == "ul":
                blocks[-1]["items"].append(item)
            else:
                blocks.append({"type": "ul", "items": [item]})
        elif is_code_paragraph(runs, num_id):
            text = raw_code_text(runs)
            if not text.strip():
                continue
            if blocks and blocks[-1]["type"] == "code":
                blocks[-1]["text"] = blocks[-1]["text"].rstrip("\n") + "\n" + text
            else:
                blocks.append({"type": "code", "text": text})
        else:
            item = clean_inline_runs(runs)
            if item:
                blocks.append({"type": "p", "runs": item})

    return blocks


def block_text(block: dict) -> str:
    if block["type"] == "p":
        return "".join(run["text"] for run in block["runs"])
    if block["type"] == "ul":
        return " ".join(
            "".join(run["text"] for run in item) for item in block["items"]
        )
    return block["text"]


def answer_text(blocks: list[dict]) -> str:
    parts = [block_text(block) for block in blocks]
    return " ".join(part for part in parts if part).strip()


def answer_summary(blocks: list[dict], target: int = 200, maximum: int = 280) -> str:
    """Krótki, samodzielny fragment odpowiedzi do opcji quizu."""
    chunks: list[str] = []
    for block in blocks:
        if block["type"] == "code":
            continue
        if block["type"] == "p":
            chunks.append("".join(run["text"] for run in block["runs"]))
        elif block["type"] == "ul":
            for item in block["items"]:
                chunks.append("".join(run["text"] for run in item))

    if not chunks:
        for block in blocks:
            if block["type"] == "code":
                chunks.extend(block["text"].splitlines())
                break

    text_parts: list[str] = []
    length = 0
    for chunk in chunks:
        chunk = re.sub(r"\s+", " ", chunk).strip()
        if not chunk:
            continue
        text_parts.append(chunk)
        length += len(chunk) + (1 if len(text_parts) > 1 else 0)
        if length >= target:
            break

    text = " ".join(text_parts).strip()
    truncated = length >= target and len(text_parts) < len(chunks)
    if len(text) > maximum:
        truncated = True
        window = text[:maximum]
        sentence_end = max(window.rfind(". "), window.rfind("? "), window.rfind("! "))
        if sentence_end >= target - 60:
            return window[: sentence_end + 1].strip()
        last_space = window.rfind(" ")
        if last_space > 80:
            window = window[:last_space]
        text = window

    if truncated:
        last_sentence = max(text.rfind(". "), text.rfind("? "), text.rfind("! "))
        if last_sentence >= target - 60:
            return text[: last_sentence + 1].strip()
        text = text.rstrip(" ,;:-–—")
        if not text.endswith((".", "?", "!")):
            text += "…"
    return text


def slugify(value: str) -> str:
    value = unicodedata.normalize("NFKC", value).translate(TRANSLITERATION).lower()
    value = re.sub(r"[^a-z0-9]+", "-", value)
    return value.strip("-") or "przedmiot"


def stable_id(subject: str, prompt: str) -> str:
    payload = f"{subject}\n{prompt}".encode("utf-8")
    return hashlib.sha1(payload).hexdigest()[:12]


def parse_document(source: Path) -> dict:
    with zipfile.ZipFile(source) as archive:
        root = ET.fromstring(archive.read("word/document.xml"))

    paragraphs = []
    for paragraph in root.iter(W + "p"):
        style, num_id = paragraph_style(paragraph)
        paragraphs.append(
            {
                "style": style,
                "num_id": num_id,
                "text": plain_text(paragraph),
                "runs": paragraph_runs(paragraph),
            }
        )

    title_index = next(
        (
            index
            for index, item in enumerate(paragraphs)
            if item["style"] == "Title"
        ),
        None,
    )
    title = next(
        (item["text"].strip() for item in paragraphs if item["style"] == "Title"),
        "Pytania i odpowiedzi na obronę inżynierską",
    )
    subtitle = ""
    if title_index is not None:
        for item in paragraphs[title_index + 1 :]:
            if item["text"].strip():
                subtitle = item["text"].strip()
                break

    start = next(
        (
            index
            for index, item in enumerate(paragraphs)
            if item["style"] == "Heading1" and item["text"].startswith("Część A")
        ),
        None,
    )
    if start is None:
        raise ValueError("Nie znaleziono początku części A w dokumencie.")

    parts: list[dict] = []
    subjects: list[dict] = []
    subject_ids: dict[str, str] = {}
    current_part: dict | None = None
    current_subject: dict | None = None
    current_question: dict | None = None
    questions: list[dict] = []

    def close_question() -> None:
        nonlocal current_question
        if current_question is None:
            return
        blocks = answer_blocks(
            current_question["answer_paragraphs"], current_question["answer_num_ids"]
        )
        if not blocks:
            raise ValueError(f"Pytanie bez odpowiedzi: {current_question['prompt']!r}")
        prompt = current_question["prompt"]
        summary = answer_summary(blocks)
        question = {
            "id": stable_id(current_question["subject"], prompt),
            "number": len(questions) + 1,
            "partId": current_question["part"],
            "subjectId": current_question["subject"],
            "stars": current_question["stars"],
            "prompt": prompt,
            "summary": summary,
            "blocks": blocks,
            "answerText": answer_text(blocks),
        }
        questions.append(question)
        current_question = None

    for item in paragraphs[start:]:
        style = item["style"]
        text = item["text"]

        if style == "Heading1":
            close_question()
            match = PART_RE.match(text.strip())
            if not match:
                raise ValueError(f"Nieznany nagłówek części: {text!r}")
            part_id = match.group(1)
            current_part = {
                "id": part_id,
                "title": text.strip(),
            }
            parts.append(current_part)
            current_subject = None
            continue

        if style == "Heading2":
            close_question()
            if current_part is None:
                raise ValueError("Przedmiot przed częścią.")
            subject_name = text.strip()
            subject_id = slugify(subject_name)
            base = subject_id
            suffix = 2
            while subject_id in subject_ids:
                subject_id = f"{base}-{suffix}"
                suffix += 1
            subject_ids[subject_id] = subject_name
            current_subject = {
                "id": subject_id,
                "name": subject_name,
                "partId": current_part["id"],
            }
            subjects.append(current_subject)
            continue

        if (
            style == "ListParagraph"
            and item["num_id"] in {"2", "5"}
            and current_part is not None
            and current_subject is not None
        ):
            close_question()
            raw = text.strip()
            star_match = STAR_RE.search(raw)
            stars = len(star_match.group(1)) if star_match else 0
            prompt = STAR_RE.sub("", raw).strip()
            query = re.sub(r"\s+", " ", prompt)
            current_question = {
                "part": current_part["id"],
                "subject": current_subject["id"],
                "stars": stars,
                "prompt": query,
                "answer_paragraphs": [],
                "answer_num_ids": [],
            }
            continue

        if current_question is not None:
            current_question["answer_paragraphs"].append(item["runs"])
            current_question["answer_num_ids"].append(item["num_id"])

    close_question()

    data = {
        "meta": {
            "title": title,
            "subtitle": subtitle,
            "language": "pl",
            "sourceFile": source.name,
            "questionCount": len(questions),
            "subjectCount": len(subjects),
            "partCount": len(parts),
            "starCounts": {
                str(stars): sum(1 for q in questions if q["stars"] == stars)
                for stars in (0, 1, 2)
            },
        },
        "parts": parts,
        "subjects": subjects,
        "questions": questions,
    }
    return data


def validate(data: dict) -> None:
    questions = data["questions"]
    subjects = data["subjects"]
    parts = data["parts"]

    errors: list[str] = []

    def check(condition: bool, message: str) -> None:
        if not condition:
            errors.append(message)

    check(len(questions) == EXPECTED["questions"], f"Liczba pytań: {len(questions)}")
    check(len(subjects) == EXPECTED["subjects"], f"Liczba przedmiotów: {len(subjects)}")
    check(
        {part["id"]: sum(1 for q in questions if q["partId"] == part["id"]) for part in parts}
        == EXPECTED["part_counts"],
        "Liczby pytań w częściach nie zgadzają się.",
    )
    check(
        {
            stars: sum(1 for q in questions if q["stars"] == stars)
            for stars in (0, 1, 2)
        }
        == EXPECTED["star_counts"],
        "Liczby pytań według gwiazdek nie zgadzają się.",
    )

    part_ids = {part["id"] for part in parts}
    subject_ids = {subject["id"] for subject in subjects}

    for index, question in enumerate(questions, start=1):
        check(question["number"] == index, f"Zła numeracja pytania {index}.")
        check(bool(question["prompt"]), f"Puste pytanie {index}.")
        check(bool(question["answerText"]), f"Pusta odpowiedź pytania {index}.")
        check(bool(question["summary"]), f"Puste podsumowanie pytania {index}.")
        check(bool(question["blocks"]), f"Brak bloków odpowiedzi pytania {index}.")
        check(question["partId"] in part_ids, f"Nieznana część w pytaniu {index}.")
        check(question["subjectId"] in subject_ids, f"Nieznany przedmiot w pytaniu {index}.")
        check("★" not in question["prompt"], f"Gwiazdka została w pytaniu {index}.")
        check(question["stars"] in {0, 1, 2}, f"Zły priorytet pytania {index}.")

    ids = [question["id"] for question in questions]
    check(len(ids) == len(set(ids)), "Identyfikatory pytań nie są unikalne.")
    prompts = [question["prompt"] for question in questions]
    check(len(prompts) == len(set(prompts)), "Pytania się powtarzają.")
    summaries = [question["summary"] for question in questions]
    check(len(summaries) == len(set(summaries)), "Podsumowania quizu się powtarzają.")

    subject_parts = {
        subject["id"]: subject["partId"] for subject in subjects
    }
    for question in questions:
        check(
            subject_parts.get(question["subjectId"]) == question["partId"],
            f"Część pytania {question['number']} nie zgadza się z przedmiotem.",
        )

    if errors:
        raise ValueError("Błąd walidacji danych:\n- " + "\n- ".join(errors))


def write_data(data: dict, output: Path) -> None:
    output.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    content = (
        "/* Wygenerowano przez tools/extract_docx.py. Nie edytuj ręcznie. */\n"
        "window.EXAM_DATA = "
        + payload
        + ";\n"
    )
    output.write_text(content, encoding="utf-8")


def print_report(data: dict, output: Path) -> None:
    questions = data["questions"]
    print(f"Zapisano: {output}")
    print(f"Pytania: {len(questions)}")
    print(f"Przedmioty: {len(data['subjects'])}, części: {len(data['parts'])}")
    print(
        "Priorytet: "
        + ", ".join(
            f"{stars}★ = {sum(1 for q in questions if q['stars'] == stars)}"
            for stars in (0, 1, 2)
        )
    )
    print(f"Rozmiar pliku: {output.stat().st_size / 1024:.0f} KB")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()

    try:
        data = parse_document(args.source)
        validate(data)
        write_data(data, args.output)
        print_report(data, args.output)
    except (OSError, KeyError, ValueError, zipfile.BadZipFile) as error:
        print(f"Błąd: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
