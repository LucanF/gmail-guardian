export const fmtNumber = (n) => (n ?? 0).toLocaleString();

export function fmtDate(ms) {
  if (!ms) return '—';
  const d = new Date(ms);
  const days = (Date.now() - ms) / 86400000;
  if (days < 1) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (days < 7) return d.toLocaleDateString([], { weekday: 'short' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: days > 300 ? 'numeric' : undefined });
}

export function fmtRelative(ms) {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

export const plural = (n, word) => `${fmtNumber(n)} ${word}${n === 1 ? '' : 's'}`;

/** 1536 -> "1.5 KB". Uses 1024 steps, like Gmail's own size search (larger:10M). */
export function fmtBytes(n) {
  if (!n) return '0 MB';
  const units = ['bytes', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, '')} ${units[i]}`;
}
