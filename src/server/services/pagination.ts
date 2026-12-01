import { paginationSchema } from "@/lib/validation/common";

export type Page<T> = { items: T[]; total: number; page: number; pageSize: number };

export function parsePagination(params: Record<string, unknown> = {}) {
  const { page, pageSize } = paginationSchema.parse(params);
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}
