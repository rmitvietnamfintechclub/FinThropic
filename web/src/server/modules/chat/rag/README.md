# chat/rag: the answering pipeline

One file per step in `steps/`, run in order by `pipeline.ts`. Each step takes a `RagContext` and returns it with
its own fields added. One owner per step; swap one step, test it alone, compare on the eval set.

| Step            | Job                                                                           | Owner                    |
| --------------- | ----------------------------------------------------------------------------- | ------------------------ |
| session         | who is asking                                                                 | AI/RAG 2                 |
| rewriteFollowUp | standalone question from the history (Must)                                   | AI/RAG 3                 |
| embedQuestion   | question to a vector                                                          | AI/RAG 3 (for AI/RAG 1)  |
| search          | vector and keyword, access filter in the SQL                                  | AI/RAG 3                 |
| mergeRrf        | merge by rank                                                                 | AI/RAG 3                 |
| rerank          | optional re-score                                                             | AI/RAG 3                 |
| threshold       | refuse when nothing is relevant                                               | AI/RAG 3                 |
| generate        | answer only from the chunks                                                   | AI/RAG 3 (for AI/RAG 1)  |
| checkCitations  | every [n] points to a retrieved chunk, one per section, numbered without gaps | AI/RAG 2                 |
| stream          | send word by word                                                             | Frontend 3 with AI/RAG 3 |

AI/RAG 1 is away until 14/12; until then AI/RAG 3 owns AI/RAG 1's steps.
