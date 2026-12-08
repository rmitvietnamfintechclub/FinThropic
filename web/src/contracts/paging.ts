import { z } from "zod";

// Every list route is paged the same way (docs/ENDPOINTS.md).

export const PAGE_SIZE = 20;

export const pageQueryShape = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(PAGE_SIZE),
};

export const pageOf = <S extends z.ZodType>(item: S) =>
  z.object({
    items: z.array(item),
    page: z.int().positive(),
    pageSize: z.int().positive(),
    total: z.int().nonnegative(),
  });
