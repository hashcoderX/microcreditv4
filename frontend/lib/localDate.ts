/**
 * Local (business) date as YYYY-MM-DD.
 * Never use `toISOString().slice(0, 10)` for a date: that is the UTC date, which is still
 * "yesterday" in Sri Lanka between 00:00 and 05:30.
 */
export const localDateString = (date: Date = new Date()): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
