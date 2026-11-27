import axios from 'axios';

/**
 * Loads every savings / investment account (all pages).
 * The pages used fixed limits before (200 or 500), so totals were silently wrong
 * once there were more accounts than the limit.
 */
export async function fetchAllSavingsAccounts<T = Record<string, unknown>>(authToken: string): Promise<T[]> {
  const perPage = 200;
  const maxPages = 100;
  const rows: T[] = [];
  let page = 1;
  let lastPage = 1;

  do {
    const response = await axios.get('/api/savings-accounts', {
      headers: { Authorization: `Bearer ${authToken}`, Accept: 'application/json' },
      params: { per_page: perPage, page },
    });

    const data = Array.isArray(response.data?.data)
      ? response.data.data
      : Array.isArray(response.data)
        ? response.data
        : [];
    rows.push(...(data as T[]));

    lastPage = Number.isFinite(Number(response.data?.last_page)) ? Number(response.data.last_page) : 1;
    page += 1;
  } while (page <= lastPage && page <= maxPages);

  return rows;
}
