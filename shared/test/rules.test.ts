import { describe, expect, it } from "vitest";
import { parseCsv, toCsv } from "@shared/csv.ts";
import { BS_MONTH_DAYS } from "@shared/bs-calendar.ts";
import { fiscalYear, formatBs, kathmanduDate, parseExpiry, toBs } from "@shared/dates.ts";
import { allocate, formatRs, lineCost, linePrice, parseRs, refundFor } from "@shared/money.ts";

describe("money", () => {
  it("rounds loose prices down and never passes MRP", () => {
    expect([1, 7, 15].map((u) => linePrice(4000, u, 15))).toEqual([266, 1866, 4000]);
    for (let mrp = 1; mrp < 3000; mrp += 37) for (const pack of [1, 3, 7, 10, 15]) for (let u = 1; u <= pack * 2; u++) {
      const p = linePrice(mrp, u, pack);
      expect(Number.isInteger(p) && p * pack <= mrp * u).toBe(true);
    }
  });
  it("includes free units in cost", () => expect(lineCost(80000, 10, 110)).toBe(7273));
  it("shares amounts without losing a paisa", () => {
    for (const [a, w] of [[100, [1, 1, 1]], [99, [10, 0, 5]], [7, [0, 0]], [1001, [333, 333, 334, 1]]] as [number, number[]][]) {
      const p = allocate(a, w); expect(p.reduce((x, y) => x + y, 0)).toBe(a); expect(p.every((x) => x >= 0)).toBe(true);
    }
  });
  it("returns in parts give back exactly what was paid", () => {
    let back = 0; for (let u = 1; u <= 7; u++) back += refundFor(1866, 7, u, back); expect(back).toBe(1866);
  });
  it("formats and reads Nepali money", () => {
    expect([12500000, 99, 100000, 1234567890, -5050].map(formatRs)).toEqual(["Rs 1,25,000.00", "Rs 0.99", "Rs 1,000.00", "Rs 1,23,45,678.90", "-Rs 50.50"]);
    expect(["1,250.5", "10", ".5", "1.234", "", "-1", "a"].map(parseRs)).toEqual([125050, 1000, 50, null, null, null, null]);
  });
});
describe("dates", () => {
  it("matches published Bikram Sambat dates", () => {
    // Hamro Patro, public holidays 2083
    const known = { "2026-04-14": "2083-1-1", "2026-09-19": "2083-6-3", "2026-10-18": "2083-7-1", "2026-11-16": "2083-7-30", "2026-11-24": "2083-8-8", "2026-12-24": "2083-9-9", "2027-01-15": "2083-10-1", "2027-02-19": "2083-11-7", "2027-03-21": "2083-12-7", "2027-04-14": "2084-1-1", "2027-07-17": "2084-4-1" };
    for (const [ad, bs] of Object.entries(known)) { const b = toBs(ad)!; expect(`${b.year}-${b.month}-${b.day}`).toBe(bs); }
    expect(formatBs("2026-12-27")).toBe("12 Poush 2083");
  });
  it("has 365 or 366 days in every year", () => { for (const m of Object.values(BS_MONTH_DAYS)) { expect(m.length).toBe(12); expect([365, 366]).toContain(m.reduce((a, b) => a + b, 0)); } });
  it("starts the fiscal year on 1 Shrawan", () => { expect(fiscalYear("2027-07-16")).toBe("2083/84"); expect(fiscalYear("2027-07-17")).toBe("2084/85"); });
  it("uses the Kathmandu day", () => { expect(kathmanduDate("2026-12-27T18:14:59Z")).toBe("2026-12-27"); expect(kathmanduDate("2026-12-27T18:15:00Z")).toBe("2026-12-28"); });
  it("reads a printed month as its last day", () => expect(["02/2028", "2027-08", "8/2027", "2027-08-15", "13/2027", "x"].map(parseExpiry)).toEqual(["2028-02-29", "2027-08-31", "2027-08-31", "2027-08-15", null, null]));
});
describe("csv", () => {
  it("round-trips quotes, commas, lines and Nepali", () => { const r = [["a,b", 'say "hi"', "दुई\nलाइन"], ["", "x", "1"]]; expect(parseCsv(toCsv(r))).toEqual(r); });
  it("stops Excel formulas but keeps numbers", () => expect(toCsv([["=1+1", "@x", "-5", -5]])).toBe("\uFEFF'=1+1,'@x,-5,-5\r\n"));
});
