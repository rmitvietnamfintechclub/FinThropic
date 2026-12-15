# Documents

Which club documents may be indexed. Every club document is embedded with the paid Gemini key only (decided 10 Dec 2026, #141). The free key sends text to Google under terms that let Google use it to improve its products, so developers use it only to test on the synthetic files in `fixtures/public/`. No document content is ever committed: real files live in `fixtures/private/` (git-ignored) on a developer's machine, or in Supabase Storage.

| Source | Level | Paid key |
| --- | --- | --- |
| Synthetic test files (`fixtures/public/`) | Member | Yes |
| Files in the club Drive folder as of 25 Nov 2026, including the Student Life guidelines | EBMB | Only after the file list in #73 marks them |
| Member-level documents uploaded later | Member | Yes, once listed in #73 |
| Any other file | Not indexed | No, until it has a row in the file list (#73) |

The two sample decks used to build and test PBI-003 are in that Drive folder, so they fall under the EBMB row: no free key, parse and chunk on a developer's machine only, embed only on the paid key after #73 marks them. The Head of Technology asked on 22 Nov 2026 that the uploaded documents be treated as confidential and access kept as small as possible.

When two versions of the same rule disagree (for example the minimum number of members or the bank), the version with the latest effective date applies (see #135).

## Social media posts

| Drive folder | File list tab | Level | Embedding key |
| --- | --- | --- | --- |
| `Social media posts/<platform>/` for Facebook, Instagram, LinkedIn and TikTok | `Social content`, one row per yearly Doc | Member | Paid only, even if an older sheet says the free key is allowed (#141) |

Use the template in the parent folder for one Doc per platform and year. Give each post a Heading 2 with its date and title, followed by `Link:`, `Text:` and `Media:`. Preserve the post's wording. Keep the template, collection notes, raw chats, comments and posts without readable text out of the index. List unreadable posts with their links under `Not collected` in the source Doc.

Before indexing, match each Doc to its file-list link, verify the Member level and export it as DOCX. Check the parsed chunks locally. Each must retain its post's date and original link, including later chunks of long posts. Real exports stay out of the test project.
