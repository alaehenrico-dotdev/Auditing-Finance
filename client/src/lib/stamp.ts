/** Date and time of a recorded change, written the same way everywhere an admin reads the trail. */
const DAY: Intl.DateTimeFormatOptions = { year: "numeric", month: "short", day: "numeric" };
const TIME: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit", second: "2-digit" };

export const stampDay = (iso: string) => new Date(iso).toLocaleDateString("en-PH", DAY);
export const stampTime = (iso: string) => new Date(iso).toLocaleTimeString("en-PH", TIME);
/** "Dec 12, 2026, 3:45:12 PM" */
export const stampFull = (iso: string) => `${stampDay(iso)}, ${stampTime(iso)}`;
