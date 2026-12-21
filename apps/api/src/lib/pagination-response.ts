import type { Response } from "express";
import { pageInfo, type Pagination } from "./pagination.js";

export function sendPage<T>(
  response: Response,
  data: T[],
  total: number,
  pagination: Pagination,
) {
  return response.json({ data, meta: pageInfo(total, pagination) });
}
