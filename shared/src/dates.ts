import { BS_EPOCH, BS_FIRST_YEAR, BS_MONTH_DAYS } from "./bs-calendar.ts";

const DAY = 86_400_000;
const KATHMANDU_OFFSET = (5 * 60 + 45) * 60_000; // Nepal has no daylight saving

export const BS_MONTHS_EN = ["Baisakh", "Jestha", "Ashadh", "Shrawan", "Bhadra", "Ashwin", "Kartik", "Mangsir", "Poush", "Magh", "Falgun", "Chaitra"];
export const BS_MONTHS_NE = ["वैशाख", "जेठ", "असार", "साउन", "भदौ", "असोज", "कात्तिक", "मंसिर", "पुस", "माघ", "फागुन", "चैत"];

/** Calendar date in Kathmandu as YYYY-MM-DD. */
export function kathmanduDate(at: Date | string = new Date()): string {
  return new Date(new Date(at).getTime() + KATHMANDU_OFFSET).toISOString().slice(0, 10);
}
export function kathmanduTime(at: Date | string): string {
  return new Date(new Date(at).getTime() + KATHMANDU_OFFSET).toISOString().slice(11, 16);
}
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
}
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY);
}
export function isDate(text: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text)) && new Date(Date.parse(text)).toISOString().slice(0, 10) === text;
}

/** Accepts MM/YYYY, YYYY-MM or a full date, and returns the last valid day. */
export function parseExpiry(text: string): string | null {
  const s = text.trim();
  if (isDate(s)) return s;
  const a = /^(\d{1,2})[/-](\d{4})$/.exec(s);
  const b = /^(\d{4})[/-](\d{1,2})$/.exec(s);
  const month = Number(a?.[1] ?? b?.[2]);
  const year = Number(a?.[2] ?? b?.[1]);
  if (!month || month > 12 || year < 2000 || year > 2100) return null;
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

export interface BsDate { year: number; month: number; day: number }

export function toBs(date: string): BsDate | null {
  let days = daysBetween(BS_EPOCH, date);
  if (Number.isNaN(days) || days < 0) return null;
  for (let year = BS_FIRST_YEAR; BS_MONTH_DAYS[year]; year++) {
    const months = BS_MONTH_DAYS[year]!;
    for (let m = 0; m < 12; m++) {
      if (days < months[m]!) return { year, month: m + 1, day: days + 1 };
      days -= months[m]!;
    }
  }
  return null;
}

/** "12 Poush 2083". Falls back to the AD date outside the table. */
export function formatBs(date: string, lang: "en" | "ne" = "en"): string {
  const bs = toBs(date);
  if (!bs) return date;
  return lang === "ne"
    ? `${neDigits(bs.day)} ${BS_MONTHS_NE[bs.month - 1]} ${neDigits(bs.year)}`
    : `${bs.day} ${BS_MONTHS_EN[bs.month - 1]} ${bs.year}`;
}
export const neDigits = (n: number | string) => String(n).replace(/\d/g, (d) => "०१२३४५६७८९"[Number(d)]!);

/** Nepal's fiscal year starts on 1 Shrawan, the fourth month: "2083/84". */
export function fiscalYear(date: string): string {
  const bs = toBs(date);
  if (!bs) throw new Error(`No Bikram Sambat calendar for ${date}`);
  const start = bs.month >= 4 ? bs.year : bs.year - 1;
  return `${start}/${String((start + 1) % 100).padStart(2, "0")}`;
}
