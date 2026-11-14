/**
 * Utility helper untuk memformat tanggal dan waktu ke standar format Indonesia (24 Jam)
 * Mencegah munculnya format AM / PM pada perangkat pengguna yang locale defaultnya US/en.
 */

const MONTHS_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
  "Jul", "Agu", "Sep", "Okt", "Nov", "Des"
];

const MONTHS_LONG = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember"
];

function toDateObj(date: string | number | Date | null | undefined): Date | null {
  if (!date) return null;
  const d = typeof date === "string" || typeof date === "number" ? new Date(date) : date;
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Format jam dan menit (24 jam): e.g. "08.30"
 */
export function formatIdTime(date: string | number | Date | null | undefined): string {
  const d = toDateObj(date);
  if (!d) return "-";
  const hours = String(d.getHours()).padStart(2, "0");
  const minutes = String(d.getMinutes()).padStart(2, "0");
  return `${hours}.${minutes}`;
}

/**
 * Format jam, menit, detik (24 jam): e.g. "08.30.45"
 */
export function formatIdTimeSeconds(date: string | number | Date | null | undefined): string {
  const d = toDateObj(date);
  if (!d) return "-";
  const hours = String(d.getHours()).padStart(2, "0");
  const minutes = String(d.getMinutes()).padStart(2, "0");
  const seconds = String(d.getSeconds()).padStart(2, "0");
  return `${hours}.${minutes}.${seconds}`;
}

/**
 * Format tanggal saja: e.g. "15 Nov 2026"
 */
export function formatIdDate(
  date: string | number | Date | null | undefined,
  longMonth = false
): string {
  const d = toDateObj(date);
  if (!d) return "-";
  const day = d.getDate();
  const month = longMonth ? MONTHS_LONG[d.getMonth()] : MONTHS_SHORT[d.getMonth()];
  const year = d.getFullYear();
  return `${day} ${month} ${year}`;
}

/**
 * Format tanggal dan waktu: e.g. "15 Nov 2026, 08.30"
 */
export function formatIdDateTime(
  date: string | number | Date | null | undefined,
  withSeconds = false
): string {
  const d = toDateObj(date);
  if (!d) return "-";
  const dateStr = formatIdDate(d);
  const timeStr = withSeconds ? formatIdTimeSeconds(d) : formatIdTime(d);
  return `${dateStr}, ${timeStr}`;
}

/**
 * Format rentang waktu ujian: e.g. "15 Nov 2026, 08.00 - 09.30"
 */
export function formatIdTimeRange(
  startsAt: string | number | Date | null | undefined,
  endsAt: string | number | Date | null | undefined
): string {
  const start = toDateObj(startsAt);
  const end = toDateObj(endsAt);
  if (!start) return "-";

  const dateStr = formatIdDate(start);
  const startTime = formatIdTime(start);
  const endTime = end ? formatIdTime(end) : "";

  return `${dateStr}, ${startTime}${endTime ? ` - ${endTime}` : ""}`;
}

