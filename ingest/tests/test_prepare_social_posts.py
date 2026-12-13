"""Offline DOCX export and readback through the worker. No club content."""

import subprocess
import sys
from pathlib import Path

from docx import Document

from steps.chunk import chunk
from steps.parse_docx import parse_docx

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "prepare-social-posts.py"


def export(tmp_path: Path, caption: str) -> Path:
    path = tmp_path / "Facebook" / "FinTech Club posts, Facebook, 2026.docx"
    path.parent.mkdir()
    doc = Document()
    doc.add_paragraph("About this export")
    doc.add_heading("2026-01-01, Example", level=2)
    doc.add_paragraph(f"Link: https://example.org/1\nText: {caption}\nMedia: picture")
    doc.add_heading("2026-01-02, No text", level=2)
    doc.add_paragraph("Link: https://example.org/2\nText: none\nMedia: video")
    doc.add_heading("Not collected", level=2)
    doc.add_paragraph("A video")
    doc.save(str(path))
    return path


def test_prepared_docs_keep_links_and_caption_and_have_stable_hashes(tmp_path: Path) -> None:
    caption = "Đăng ký tham gia. " * 300
    path = export(tmp_path, caption)
    original = path.read_bytes()
    outputs = []
    for name in ("first", "second"):
        root = tmp_path / name
        subprocess.run([sys.executable, SCRIPT, "--out", root, path], check=True)
        outputs.append(root / "Social media posts" / path.parent.name / path.name)
    assert path.read_bytes() == original
    assert outputs[0].read_bytes() == outputs[1].read_bytes()
    chunks = chunk("example", parse_docx(str(outputs[0])))
    assert len(chunks) > 1
    pieces = []
    for item in chunks:
        assert item.section == "2026-01-01, Example"
        assert item.text.startswith(f"{item.section}\nLink: https://example.org/1\nText: ")
        pieces.append(item.text.split("Text: ", 1)[1].split("\nMedia:")[0])
    assert " ".join(pieces) == caption.strip()


def test_invalid_input_leaves_no_partial_export(tmp_path: Path) -> None:
    path = export(tmp_path, "Example")
    folder = tmp_path / "output"
    result = subprocess.run([sys.executable, SCRIPT, "--out", folder, path, path])
    assert result.returncode != 0
    assert not folder.exists()


def test_no_readable_posts_never_creates_an_indexable_doc(tmp_path: Path) -> None:
    path = export(tmp_path, "none")
    folder = tmp_path / "output"
    result = subprocess.run([sys.executable, SCRIPT, "--out", folder, path])
    assert result.returncode != 0
    assert not folder.exists()
