-- 0012_search_stop_word_collisions.sql
-- PBI-020.9 (#301): drop Vietnamese function words that turn into English stop
-- words once their accents are stripped (ADR 0024, follow-up 2).
--
-- keyword_tsquery (0006) removes stop words while the accents are still there,
-- then strips them. A Vietnamese word missing from the accented list survives
-- that first step and, without its marks, can become an English stop word:
-- "có thể" gives "the", "ít" gives "it", "à" gives "a". Chunks keep English stop
-- words in fts_unaccent, so such a word matches almost every English chunk and
-- only adds noise to the ranking.
--
-- How the new words were found: for every English word in the list, every
-- accented spelling that strips back to it (a, an, the, be, to, on, at, it, do,
-- can, me, my, ...). Only function words are added, like the ones already in
-- the list:
--   à (question particle), thể (modal, "có thể"), tớ (I), ít (few),
--   ắt (surely, "ắt hẳn"), ơn (politeness, "cảm ơn", like "xin" and "vui lòng"),
--   ở (at, in; like "tại"). "ở" gives "o", not an English stop word, but it is
--   a preposition and belongs in the list on its own.
--
-- Known noise, left in on purpose: these also strip to an English stop word,
-- but they are real terms, and dropping them would lose them:
--   an:  án (dự án, project), ăn (eat), ân, ấn (ấn phẩm), ẩn
--   the: thẻ (card), thề, thê, thệ (tuyên thệ)
--   be:  bé, bê, bè, bẻ, bế, bề (bề mặt), bể, bệ
--   to:  tô, tố (yếu tố), tổ (tổ chức), tờ (tờ khai), tỏ
--   on:  ôn (ôn tập), ổn, ồn
--   at:  át, ất
--   do:  đo, đỏ, đồ, độ, đô, đổ, đỗ, đỡ, dở, dò
--   can: cần (need), căn (căn cứ), cán (cán bộ), cạn, cản, cận, cẩn, cắn, cặn
--   me:  mẹ, mê, mẻ
--   my:  Mỹ, mỹ (mỹ thuật), mỳ
-- Same trade-off as 0006: a little noise costs less than losing a real term.
--
-- Only the list changes. keyword_tsquery and search_chunks_keyword call this
-- function, so they pick it up as is; fts_unaccent does not use it, so no
-- chunk needs to be indexed again.
create or replace function public.search_stop_words()
returns text[]
language sql
immutable
parallel safe
set search_path = ''
as $$
  select array[
    -- Vietnamese, as typed with tone marks
    'là', 'của', 'và', 'các', 'những', 'có', 'không', 'được', 'cho', 'với',
    'trong', 'này', 'đó', 'thì', 'mà', 'như', 'để', 'về', 'từ', 'một',
    'cũng', 'đã', 'sẽ', 'đang', 'rất', 'hay', 'hoặc', 'nếu', 'khi', 'bị',
    'bởi', 'tại', 'gì', 'nào', 'sao', 'nhiêu', 'ai', 'đâu', 'thế',
    'tôi', 'bạn', 'mình', 'xin', 'hỏi', 'vui', 'lòng', 'ạ', 'nhé', 'ơi',
    'vậy', 'nhỉ', 'chứ', 'nhưng',
    -- Vietnamese that would become an English stop word without accents (#301)
    'à', 'thể', 'tớ', 'ít', 'ắt', 'ơn', 'ở',
    -- Vietnamese without tone marks, only where the bare form is not itself
    -- a common meaningful word
    'la', 'cua', 'va', 'cac', 'nhung', 'khong', 'duoc', 'gi', 'nao', 'nhieu',
    -- English
    'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'of', 'to', 'in', 'on',
    'at', 'for', 'and', 'or', 'with', 'by', 'from', 'about', 'as', 'it', 'this',
    'that', 'what', 'which', 'who', 'whom', 'how', 'when', 'where', 'why',
    'do', 'does', 'did', 'can', 'could', 'should', 'would', 'will', 'i', 'me',
    'my', 'we', 'our', 'you', 'your', 'please', 'mean', 'means', 'tell'
  ]
$$;
