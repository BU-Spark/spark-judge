/** "Fri, Dec 11 · 4:00 PM – 7:00 PM ET" for an event page masthead. */
const EASTERN = "America/New_York";

export function formatEventWhen(startDate: number, endDate: number) {
  const day = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: EASTERN,
  }).format(startDate);
  const time = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: EASTERN,
  });
  return `${day} · ${time.format(startDate)} – ${time.format(endDate)} ET`;
}
