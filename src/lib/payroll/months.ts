import type { Db } from "@/lib/tenant";

const DAY_MS = 86_400_000;

export const utcDay = (key: string) => new Date(`${key}T00:00:00.000Z`);
export const keyOf = (d: Date) => d.toISOString().slice(0, 10);

/** Jours (AAAA-MM-JJ) du mois « AAAA-MM ». */
export function monthDays(month: string): string[] {
  const [y, m] = month.split("-").map(Number);
  const out: string[] = [];
  for (let t = Date.UTC(y, m - 1, 1); new Date(t).getUTCMonth() === m - 1; t += DAY_MS) out.push(keyOf(new Date(t)));
  return out;
}

export function monthBounds(month: string): { start: Date; end: Date; startKey: string; endKey: string } {
  const days = monthDays(month);
  return { start: utcDay(days[0]), end: utcDay(days[days.length - 1]), startKey: days[0], endKey: days[days.length - 1] };
}

export function isWeekend(key: string): boolean {
  const wd = utcDay(key).getUTCDay();
  return wd === 0 || wd === 6;
}

/** Lundi de la semaine du jour (clé de regroupement des heures sup). */
export function weekKey(key: string): string {
  const d = utcDay(key);
  const offset = (d.getUTCDay() + 6) % 7;
  return keyOf(new Date(d.getTime() - offset * DAY_MS));
}

/** Jours fériés du mois : dates exactes et fêtes récurrentes (même jour et mois chaque année). */
export async function holidayKeys(db: Db, month: string): Promise<Set<string>> {
  const { start, end } = monthBounds(month);
  const rows = await db.holiday.findMany({
    where: { OR: [{ date: { gte: start, lte: end } }, { recurring: true }] },
    select: { date: true, recurring: true },
  });
  const mm = month.slice(5, 7);
  const keys = new Set<string>();
  for (const h of rows) {
    const k = keyOf(h.date);
    if (k.startsWith(month)) keys.add(k);
    else if (h.recurring && k.slice(5, 7) === mm) keys.add(`${month}-${k.slice(8, 10)}`);
  }
  return keys;
}

export function workingDayKeys(month: string, holidays: Set<string>): string[] {
  return monthDays(month).filter((k) => !isWeekend(k) && !holidays.has(k));
}
