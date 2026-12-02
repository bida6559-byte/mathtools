/** Accepts Date, Firestore Timestamp, ISO string or millis. */
export function asDate(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  return new Date(value);
}

// Ghana is on GMT (UTC+0) all year.
const TIME_ZONE = 'Africa/Accra';

const dateTimeFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

const timeFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
});

/** "Dec 1, 10:15 AM" */
export function formatDateTime(date) {
  return date ? dateTimeFmt.format(asDate(date)) : null;
}

/** "6:42 PM" */
export function formatTime(date) {
  return date ? timeFmt.format(asDate(date)) : null;
}

export function formatRelative(date) {
  const seconds = Math.max(0, Math.round((Date.now() - asDate(date).getTime()) / 1000));
  if (seconds < 60) return 'Just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`;
  return formatDateTime(date);
}

export const toGhs = (pesewas) => Math.round(pesewas) / 100;
export const toPesewas = (ghs) => Math.round(Number(ghs) * 100);
