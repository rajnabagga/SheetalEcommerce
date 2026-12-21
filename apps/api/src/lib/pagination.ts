import { z } from "zod";

const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type Pagination = {
  page: number;
  limit: number;
  skip: number;
};

export function parsePagination(query: unknown): Pagination {
  const { page, limit } = paginationQuerySchema.parse(query);
  return { page, limit, skip: (page - 1) * limit };
}

export function pageInfo(total: number, pagination: Pagination) {
  return {
    page: pagination.page,
    limit: pagination.limit,
    total,
    totalPages: Math.ceil(total / pagination.limit),
  };
}
