export function parseByteRange(
  header: string | null,
  total: number
): { start: number; end: number } | null {
  if (!header || total <= 0) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match) return null;

  const [, startStr, endStr] = match;
  // Suffix byte range: bytes=-N (last N bytes)
  if (!startStr && endStr) {
    const suffix = Number(endStr);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    const start = Math.max(0, total - suffix);
    return { start, end: total - 1 };
  }
  if (!startStr && !endStr) return null;

  const start = Number(startStr);
  const end = endStr ? Math.min(total - 1, Number(endStr)) : total - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= total || start > end) {
    return null;
  }
  return { start, end };
}
