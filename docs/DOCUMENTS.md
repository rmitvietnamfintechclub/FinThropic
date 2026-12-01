# Documents

Which club documents may be indexed, and with which Gemini key. The free key sends text to Google under terms that let Google use it to improve its products; the paid key does not. On 1 Dec 2026 the Project Leader allowed the free key for club files listed in #73. No document content is ever committed: real files live in `fixtures/private/` (git-ignored) on a developer's machine, or in Supabase Storage.

| Source | Level | Free key | Paid key |
| --- | --- | --- | --- |
| Synthetic test files (`fixtures/public/`) | Member | Yes | Yes |
| Files in the club Drive folder as of 25 Nov 2026, including the Student Life guidelines | EBMB | Yes, once listed in #73 | Yes, once listed in #73 |
| Member-level documents uploaded later | Member | Yes, once listed in #73 | Yes, once listed in #73 |
| Any other file | Not indexed | No | No, until it has a row in the file list (#73) |

The two sample decks used to build and test PBI-003 are in that Drive folder, so they fall under the EBMB row: either key, once #73 lists them. The Head of Technology asked on 22 Nov 2026 that the uploaded documents be treated as confidential and access kept as small as possible.

When two versions of the same rule disagree (for example the minimum number of members or the bank), the version with the latest effective date applies (see #135).
