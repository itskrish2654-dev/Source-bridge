export function normalizePublicUrlInput(input: unknown): string {
  if (typeof input !== 'string') throw new Error('Enter a public website URL.');
  const value = input.trim();
  if (!value || value.length > 2_000) throw new Error('Enter a public website URL under 2,000 characters.');
  if (/^https?:\/\//i.test(value)) return value;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^[a-z0-9.-]+:\d+(?:[/?#]|$)/i.test(value)) {
    throw new Error('Only http:// and https:// URLs can be checked.');
  }
  if (value.startsWith('//')) throw new Error('Enter a public website domain.');
  return `https://${value}`;
}
