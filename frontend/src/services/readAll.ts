import { unwrap } from './errors';

/** The data API returns at most this many rows per request. */
export const PAGE_SIZE = 1000;

/** Reads every matching row. The query must order by something unique, or pages could overlap. */
export async function readAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const batch = unwrap(await page(from, from + PAGE_SIZE - 1)) as T[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) return rows;
  }
}
