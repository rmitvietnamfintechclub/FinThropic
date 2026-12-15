"""Make private, text-only DOCX copies of the yearly club post exports (#384).

Run from the repository root with ingest/requirements.txt installed. Pass only
the yearly Docs listed in the Social content tab. Keep both folders private.
Use the new directory as the loader's --drive. The source Docs are untouched.
"""

from __future__ import annotations

import argparse
import io
import re
import sys
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from docx import Document

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ingest"))

from config import CHARS_PER_TOKEN, CHUNK_TARGET_TOKENS
from steps.chunk import chunk
from steps.parse_docx import parse_docx

YEARLY = re.compile(r"FinTech Club posts, (Facebook|Instagram|LinkedIn|TikTok), (\d{4})\.docx")
POST = re.compile(
    r"(?P<title>\d{4}-\d\d-\d\d[^\n]*)(?:\nDate: [^\n]*)?\n"
    r"(?P<link>Link: https://\S+)\nText:\s*(?P<caption>.*?)\n(?P<media>Media: [^\n]+)",
    re.DOTALL,
)


def parts(text: str, budget: int) -> list[str]:
    """Prefer word boundaries. Never break or truncate an unbroken URL."""
    if budget < 1:
        raise ValueError("post heading and link exceed the chunk budget")
    pieces = []
    while len(text) > budget:
        split = max(text.rfind(" ", 0, budget + 1), text.rfind("\n", 0, budget + 1))
        if split <= 0:
            raise ValueError("a word exceeds the remaining chunk budget")
        pieces.append(text[:split].rstrip())
        text = text[split:].lstrip()
    if text:
        pieces.append(text)
    return pieces


def prepare(source: Path, root: Path) -> tuple[int, int, int]:
    match = YEARLY.fullmatch(source.name)
    if not match or source.parent.name != match[1]:
        raise ValueError("expected a yearly Doc in its matching platform folder")
    target = root / "Social media posts" / match[1] / source.name
    target.parent.mkdir(parents=True, exist_ok=True)
    doc = Document()
    expected = []
    included = skipped = 0
    for section in parse_docx(str(source)):
        if not section.heading_path and section.number == 1 and "Link:" not in section.text:
            continue  # the template introduction
        if section.heading_path == "Not collected":
            continue
        post = POST.fullmatch(section.text)
        if not post or post["title"] != section.heading_path:
            raise ValueError(f"check post template in section {section.number}")
        caption = post["caption"].strip()
        if not caption or caption.casefold() == "none":
            skipped += 1
            continue
        title, link, media = post["title"], post["link"], post["media"]
        header = f"{title}\n{link}\nText: "
        budget = CHARS_PER_TOKEN * CHUNK_TARGET_TOKENS - len(header) - len(media) - 1
        for part in parts(caption, budget):
            doc.add_heading(title, level=2)
            doc.add_paragraph(f"{link}\nText: {part}\n{media}")
            expected.append(f"{header}{part}\n{media}")
        included += 1
    if not included:
        raise ValueError("no readable posts")
    # A DOCX is a ZIP. Ignore the current time in its entries so identical reruns
    # have identical loader hashes. A failed verification never publishes a file.
    buf = io.BytesIO()
    doc.save(buf)
    with ZipFile(buf) as original, ZipFile(target, "x") as result:
        for name in original.namelist():
            result.writestr(ZipInfo(name), original.read(name), compress_type=ZIP_DEFLATED)
    parsed = chunk("check", parse_docx(str(target)))
    if [item.text for item in parsed] != expected:
        raise ValueError("chunk text differs from the prepared posts")
    return included, skipped, len(parsed)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True, type=Path, help="new staging directory")
    parser.add_argument("docs", type=Path, nargs="+")
    args = parser.parse_args()
    if args.out.exists():
        parser.error("choose a new output directory")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.out.parent) as tmp:
        for i, source in enumerate(args.docs, 1):
            try:
                posts, skipped, chunks = prepare(source, Path(tmp))
            except (OSError, ValueError) as exc:
                parser.error(f"input {i}: {exc}")
            print(f"Input {i}: {posts} posts, {skipped} unreadable, {chunks} chunks")
        Path(tmp).rename(args.out)


if __name__ == "__main__":
    main()
