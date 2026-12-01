const opts = (tz: string, o: Intl.DateTimeFormatOptions) => ({ timeZone: tz, ...o });

export function formatDateTime(d: Date | string, tz: string) {
  return new Intl.DateTimeFormat(
    "en-IN",
    opts(tz, {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    }),
  ).format(new Date(d));
}
export function formatDate(d: Date | string, tz = "UTC") {
  return new Intl.DateTimeFormat(
    "en-IN",
    opts(tz, { day: "numeric", month: "short", year: "numeric" }),
  ).format(new Date(d));
}
export function formatTime(d: Date | string, tz: string) {
  return new Intl.DateTimeFormat("en-IN", opts(tz, { hour: "numeric", minute: "2-digit" })).format(
    new Date(d),
  );
}
export function titleCase(s: string) {
  return s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");
}
/** ISO → value for <input type="datetime-local"> in the browser's zone. */
export function toLocalInput(iso: string | Date | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
/** Date-only values are stored at UTC midnight. */
export function toDateInput(iso: string | Date | null | undefined) {
  return iso ? new Date(iso).toISOString().slice(0, 10) : "";
}
