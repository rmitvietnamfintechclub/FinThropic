# 0043 Read pages without text with Tesseract

Status: accepted
Date: 2026-12-23   Decided by: Project Leader

## Context
The RMIT Club Program Operation Guideline, the club's main rule book (37 pages), was indexed as 41 chunks that hold little more than "Page 12 of 37". It was saved with "Microsoft Print to PDF", which draws each letter as a shape, so the file has no text to extract. Search could never find anything in it, and nothing reported a problem, because the page number counted as readable text. Of about 1,666 PDF pages in the approved list, 422 hold fewer than 80 letters. Some of those are pictures, some are pages like these.

## Options
- **(a) Ask the board for the original Word files:** exact text, but one request per file, and the next printed PDF fails in silence again.
- **(b) Send the page picture to a Gemini model:** reads tables well, but costs money per page, can invent words, and is another service that sees the document.
- **(c) Tesseract, through PyMuPDF's `get_textpage_ocr`:** free, runs on the worker, gives the same result every time. It is weak on flow charts and needs a system package.

## Decision
(c). A PDF page is read with OCR when it has fewer than 200 letters and holds a picture or drawing. The OCR text replaces the page's own only when it is more than twice as long plus 100 letters, so a slide with a title and a logo keeps its exact text. A page that has text is never sent to OCR.

A worker without Tesseract fails such a file with a clear reason. Skipping it would mark the file ready with nothing in it to find, which is the fault this fixes.

## Consequences
- The guideline goes from near nothing to 77,522 characters in 105 seconds, about 3 seconds a page.
- `PIPELINE_VERSION` is `v5`, so the next approved Drive run embeds every document again: about 2.1 million tokens, 0.32 USD at 0.15 USD per million. Until that run, production still holds the empty chunks.
- OCR text has small errors, mostly in footers and flow charts. The original file is still better where the board has it.
- Developers need Tesseract with Vietnamese (`brew install tesseract tesseract-lang`) to run the PDF tests.
