# Test fixtures

Files the indexing tests read. Everything in `public/` is synthetic: invented text, no real club names,
people, amounts or sponsors, because this repository is public.

## public/

| File | Pages | What it is | What the pipeline should do |
| --- | --- | --- | --- |
| `five-page-text.pdf` | 5 | A slide deck exported to PDF (A4 landscape). A title and four bullet points on every page, a repeated footer and a printed `n / 5` page number. Text only, no pictures. | Status `ready`, 5 chunks, one per page, pages 1 to 5. The footer and page numbers are dropped. (PBI-003 TC1) |
| `scanned-no-text.pdf` | 1 | One slide printed to an image: a grey, slightly crooked JPEG with no text layer. You cannot select any text. | Status `failed`, error `no readable text`, 0 chunks. (PBI-003 TC2) |
| `mixed-text-and-picture.pdf` | 2 | Page 1 is a text slide. Page 2 is a dashboard screenshot with only a one-word title. | Status `ready` with the warning `page 2: picture, little text`. 1 chunk, from page 1. (PBI-003 TC3) |
| `headings.docx` | 3 sections | A DOCX with a header, Heading 1 / Heading 2 / Heading 1, a Caption paragraph and a 2×3 table, a Vietnamese paragraph and one small picture. | Status `ready`; 3 chunks with the heading path in `section`; the table caption and rows become text; the header is ignored. (PBI-007.1) |
| `budget.xlsx` | 2 sheets | A workbook with visible Budget and Events sheets, a hidden Notes sheet, 25 data rows (so the 20-row groups split), a merged cell, a formula and a Vietnamese row. | Status `ready`; blocks carry the sheet name and first row; Notes is skipped; the formula is kept as text; the merged note appears once. (PBI-007.2) |
| `events.csv` | 1 sheet | UTF-8 with BOM, comma separated, with Vietnamese text. | Status `ready`; blocks carry `sheet=None` and the first row; Vietnamese survives. (PBI-007.2) |
| `corrupt.docx` | — | 40 bytes of plain text with a `.docx` suffix. | Status `failed`, reason `the file is not a valid DOCX`; the batch continues. (PBI-007.3) |
| `protected.xlsx` | — | The OLE container signature followed by zeros: what a password-protected OOXML file looks like. | Status `failed`, reason `the file is password protected`; the batch continues. (PBI-007.3) |

## The four-type end-to-end test

`ingest/tests/test_all_types.py` (PBI-007.4) runs one batch over one file of each type, through every
step with the fake embedder and the fake writer (no network, no database), and checks that every stored
chunk is embedded, versioned and carries the location its citation needs (PBI-010):

| Type | File | Chunks | Location on every chunk |
| --- | --- | --- | --- |
| PDF | `five-page-text.pdf` | 5 | `page` 1 to 5 |
| DOCX | `headings.docx` | 3 | `section`: `1. Budget rules`, `1. Budget rules > 1.1 Approval flow`, `2. Events` |
| XLSX | `budget.xlsx` | 3 | `sheet` and first `row`: Budget 2, Budget 22, Events 2 (hidden Notes skipped) |
| CSV | `events.csv` | 1 | first `row` 2, `sheet` empty |

If a change to a parser or the chunker changes these numbers on purpose, update the test and this table
in the same pull request.

Each file is under 500 KB. Check a file in any PDF viewer: if you can highlight the text on a page, that page
has a text layer; if you cannot, it is a picture only.

## private/

Real club files for local runs only. Git ignores everything here except `.gitkeep`: never commit a real
file. Check with `git check-ignore fixtures/private/anything.pdf` (it prints the path when the file is
ignored).
