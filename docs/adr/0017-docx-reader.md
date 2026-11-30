# 0017 DOCX reader

Status: accepted
Date: 2026-11-29   Decided by: Gia Phat

## Context
The indexing worker must read an approved DOCX in document order, keep the heading path for
citations, keep table rows and captions, and count pictures for the `page N: picture, little text`
warning. The PDF reader uses PyMuPDF (ADR 0015); a DOCX is a ZIP of Office Open XML, so it needs a
different reader. Adding one is a dependency and a new pattern, which needs an ADR.

## Options
1. python-docx — MIT, pure Python, reads paragraphs, styles, tables and inline shapes through a
   small object model. It has no layout engine or page rendering, and body-level content controls
   need a short XML descent.
2. Mammoth — BSD, converts DOCX to HTML; convenient for text, but heading paths, table rows and
   image counts need post-processing, and it adds a converter that the worker would not otherwise
   need.
3. Raw lxml — only the existing XML dependency, but reimplements styles, tables, merged cells and
   relationships; too much for this parser.

## Decision
Option 1: python-docx, pinned `python-docx>=1.2,<2` in `ingest/requirements.txt` and imported as
`docx`. The reader is confined to `steps/parse_docx.py`; other steps see only the `Section`
dataclass.

The reader walks `w:p` and `w:tbl` body children in order. It descends into `w:sdt/w:sdtContent`
so text inside a body-level content control is not skipped, keeps a Caption paragraph in reading
order, deduplicates a merged table cell by its `w:tc` identity, and counts `w:drawing` elements in
ordinary paragraphs, heading paragraphs and table cells.

## Consequences
- MIT; pure Python, with `lxml` already present as a transitive dependency. No native build.
- A DOCX has sections and headings, not page numbers. DOCX chunks therefore have `page=None`.
  `web/src/contracts/chat.dto.ts` still requires `page` to be a positive integer, so a DOCX chunk
  cannot become a chat citation until PBI-010. Do not route DOCX chunks to chat answers before that.
- A section is the text between headings, and the heading line stays at the top of its section; the
  heading can appear both in `Section.heading_path` and in `Section.text`. That duplication is
  intentional because the heading is part of the readable text.
- Body-level content controls are read recursively. An inline `w:sdt` inside a paragraph is out of
  scope, as is a nested table inside a cell; both are noted for a follow-up rather than silently
  claimed.
- Captions are ordinary paragraphs in reading order. Their position above or below a table is
  preserved, but no caption-to-table association is stored.
- Pictures are counted, not extracted or described. Vision and OCR remain follow-ups; a page or
  section with pictures and little text gets the existing warning.
- A merged cell contributes its text once, at the left-most grid column, and its pictures are
  counted once.
