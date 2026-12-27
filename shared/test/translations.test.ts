import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import ne from "../../client/src/i18n/ne.json";
import { ERRORS } from "../../client/src/errors.ts";

export function keys(): string[] {
  const files = readdirSync("client/src", { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync("client/src/" + f, "utf8"));
  return [...new Set(files.flatMap((s) => [...s.matchAll(/\b(?:t|msg)\(\s*("(?:[^"\\]|\\.)*")/g)].map((m) => JSON.parse(m[1]!) as string)))].sort();
}
it("has Nepali for every sentence, with the same blanks", () => {
  const n = ne as Record<string, string>, all = keys();
  expect(all.filter((k) => !n[k])).toEqual([]);
  expect(Object.keys(n).filter((k) => !all.includes(k))).toEqual([]);
  const blanks = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join();
  expect(all.filter((k) => blanks(k) !== blanks(n[k]!))).toEqual([]);
});
it("explains every code the server can send", () => {
  const src = readdirSync("server/src", { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts")).map((f) => readFileSync("server/src/" + f, "utf8")).join("\n") + readFileSync("shared/src/schemas.ts", "utf8");
  const codes = [...src.matchAll(/(?:new AppError\(|code: |bad\([^,]+, |message: |ctx\.addIssue.*message: |\.min\([^,)]+, |\.regex\([^)]*\), |refine\([^"]*, )"([a-z_]+)"/g)].map((m) => m[1]!).filter((c) => !c.endsWith("_") && c !== "custom");
  expect([...new Set(codes)].filter((c) => !ERRORS[c])).toEqual([]);
});
