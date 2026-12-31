import { readFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";
import PDFDocument from "pdfkit";
import { toCsv } from "@shared/csv.ts";
import { formatBs } from "@shared/dates.ts";
import { formatRs, paisaToText } from "@shared/money.ts";
import nepali from "../../../client/src/i18n/ne.json";
import type { Store } from "../store.ts";
import type { Report } from "./reports.ts";

export type Format = "xlsx" | "pdf" | "csv";
export interface Heading { shop: string; title: string; period: string; lang: "en" | "ne" }
type Column = Report["columns"][number];
type Cell = string | number | null | undefined;
export const say = (lang: Heading["lang"], text: string) => (lang === "ne" ? ((nepali as Record<string, string>)[text] ?? text) : text);
/** Codes kept in the database, with the words people should read. */
const WORDS: Record<string, string> = { disposal: "Disposed", damaged_out: "Damaged", adjustment: "Stock adjustment", voided: "Voided", saved: "Saved", yes: "Yes", no: "No" };
const word = (h: Heading, c: Column, v: Cell) => (c.key === "type" || c.key === "status" ? say(h.lang, WORDS[String(v)] ?? String(v ?? "")) : v);
const isNumber = (c: Column) => c.type === "money" || c.type === "number";

export function toCsvFile(r: Report, h: Heading): string {
  const out = (c: Column, v: Cell) => (v === null || v === undefined ? "" : c.type === "money" ? paisaToText(Number(v)) : (word(h, c, v) ?? ""));
  return toCsv([r.columns.map((c) => say(h.lang, c.label) + (c.type === "money" ? " (Rs)" : "")), ...r.rows.map((x) => r.columns.map((c) => out(c, x[c.key]))), r.columns.map((c, i) => (c.key in r.totals ? out(c, r.totals[c.key]) : i === 0 ? say(h.lang, "Total") : ""))]);
}

// --- Excel ---
/** An .xlsx file is a zip of small XML files. */
export function zip(files: [string, string][]): Buffer {
  const parts: Buffer[] = [], list: Buffer[] = []; let at = 0;
  for (const [name, text] of files) {
    const raw = Buffer.from(text), data = deflateRawSync(raw), n = Buffer.from(name), info = Buffer.alloc(26);
    info.writeUInt16LE(20, 0); info.writeUInt16LE(0x800, 2); info.writeUInt16LE(8, 4); info.writeUInt16LE(0x21, 8); info.writeUInt32LE(crc32(raw), 10); info.writeUInt32LE(data.length, 14); info.writeUInt32LE(raw.length, 18); info.writeUInt16LE(n.length, 22);
    const head = Buffer.concat([Buffer.from("PK\x03\x04"), info, n]), tail = Buffer.alloc(14); tail.writeUInt32LE(at, 10);
    parts.push(head, data); list.push(Buffer.concat([Buffer.from("PK\x01\x02\x14\x00"), info, tail, n])); at += head.length + data.length;
  }
  const dir = Buffer.concat(list), end = Buffer.alloc(22); end.write("PK\x05\x06", 0, "latin1"); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}
// Characters that XML does not allow are dropped.
const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const letter = (i: number): string => (i >= 26 ? letter(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', NS = "http://schemas.openxmlformats.org";
const STYLE = { plain: 0, title: 1, head: 2, headNum: 3, money: 4, count: 5, date: 6, total: 7, totalMoney: 8, totalCount: 9, quiet: 10 };

export function toXlsx(r: Report, h: Heading): Buffer {
  // The Bikram Sambat date gets its own column, because Excel can only sort and calculate with the AD date.
  const cols = r.columns.flatMap((c) => (c.type === "date" ? [{ c, bs: false }, { c, bs: true }] : [{ c, bs: false }]));
  const text = (i: number, row: number, v: string, style: number) => `<c r="${letter(i)}${row}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
  const num = (i: number, row: number, v: number, style: number, formula?: string) => `<c r="${letter(i)}${row}" s="${style}">${formula ? `<f>${formula}</f>` : ""}<v>${v}</v></c>`;
  const name = ({ c, bs }: (typeof cols)[number]) => say(h.lang, c.label) + (c.type === "money" ? " (Rs)" : c.type === "date" ? (bs ? " (BS)" : " (AD)") : "");
  const first = 6, last = first + r.rows.length - 1, width = cols.map((x) => Math.max(name(x).length + 4, 11));
  const line = (n: number, cells: string) => `<row r="${n}">${cells}</row>`;
  const body = r.rows.map((x, n) => line(first + n, cols.map(({ c, bs }, i) => {
    const v = x[c.key]; if (v === null || v === undefined || v === "") return "";
    if (c.type === "date") return bs ? text(i, first + n, formatBs(String(v), h.lang), STYLE.plain) : num(i, first + n, Date.parse(String(v)) / 86_400_000 + 25569, STYLE.date);
    if (isNumber(c)) return num(i, first + n, c.type === "money" ? Number(v) / 100 : Number(v), c.type === "money" ? STYLE.money : STYLE.count);
    const s = String(word(h, c, v)); width[i] = Math.min(45, Math.max(width[i]!, s.length + 2)); return text(i, first + n, s, STYLE.plain);
  }).join("")));
  cols.forEach(({ c, bs }, i) => { if (c.type === "money") width[i] = Math.max(width[i]!, 16); if (bs) width[i] = Math.max(width[i]!, 18); });
  // The total follows the filter: hide rows in Excel and it changes.
  const total = r.rows.length ? line(last + 1, cols.map(({ c, bs }, i) => (!bs && c.key in r.totals ? num(i, last + 1, c.type === "money" ? r.totals[c.key]! / 100 : r.totals[c.key]!, c.type === "money" ? STYLE.totalMoney : STYLE.totalCount, `SUBTOTAL(109,${letter(i)}${first}:${letter(i)}${last})`) : text(i, last + 1, i === 0 ? say(h.lang, "Total") : "", STYLE.total))).join("")) : "";
  const end = letter(cols.length - 1), sheet = `${XML}<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0"><pane ySplit="5" topLeftCell="A6" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${width.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${line(1, text(0, 1, h.shop, STYLE.title))}${line(2, text(0, 2, h.title, STYLE.title))}${line(3, text(0, 3, h.period, STYLE.quiet))}${line(5, cols.map((x, i) => text(i, 5, name(x), isNumber(x.c) ? STYLE.headNum : STYLE.head)).join(""))}${body.join("")}${total}</sheetData>${r.rows.length ? `<autoFilter ref="A5:${end}${last}"/>` : ""}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${cols.length > 6 ? "landscape" : "portrait"}" fitToWidth="1" fitToHeight="0"/></worksheet>`;
  const xf = (o: { n?: number; f?: number; fill?: number; b?: number; right?: boolean; left?: boolean }) => `<xf numFmtId="${o.n ?? 0}" fontId="${o.f ?? 0}" fillId="${o.fill ?? 0}" borderId="${o.b ?? 0}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"${o.right ? ' horizontal="right"' : o.left ? ' horizontal="left"' : ""}/></xf>`;
  const styles = `${XML}<styleSheet xmlns="${NS}/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="[&gt;=10000000]##\\,##\\,##\\,##0.00;[&gt;=100000]##\\,##\\,##0.00;##,##0.00"/><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd"/></numFmts><fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><color rgb="FF04685F"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF5A6A7E"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF04685F"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top style="medium"><color rgb="FF04685F"/></top><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="11">${[{}, { f: 1 }, { f: 2, fill: 2 }, { f: 2, fill: 2, right: true }, { n: 164 }, { n: 3 }, { n: 165, left: true }, { f: 3, b: 1 }, { n: 164, f: 3, b: 1 }, { n: 3, f: 3, b: 1 }, { f: 4 }].map(xf).join("")}</cellXfs></styleSheet>`;
  const R = `${NS}/officeDocument/2006/relationships`, rel = (items: [string, string][]) => `${XML}<Relationships xmlns="${NS}/package/2006/relationships">${items.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${R}/${type}" Target="${target}"/>`).join("")}</Relationships>`;
  const tab = xml(h.title.replace(/[\\/?*[\]:]/g, " ").slice(0, 31));
  return zip([
    ["[Content_Types].xml", `${XML}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ["_rels/.rels", rel([["officeDocument", "xl/workbook.xml"]])],
    ["xl/workbook.xml", `${XML}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${R}"><sheets><sheet name="${tab}" sheetId="1" r:id="rId1"/></sheets>${r.rows.length ? `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${tab.replaceAll("'", "''")}'!$A$5:$${end}$${last}</definedName><definedName name="_xlnm.Print_Titles" localSheetId="0">'${tab.replaceAll("'", "''")}'!$5:$5</definedName></definedNames>` : ""}</workbook>`],
    ["xl/_rels/workbook.xml.rels", rel([["worksheet", "worksheets/sheet1.xml"], ["styles", "styles.xml"]])],
    ["xl/styles.xml", styles], ["xl/worksheets/sheet1.xml", sheet],
  ]);
}

// --- PDF ---
const INK = "#16242b", QUIET = "#5a6a7e", GREEN = "#04685f", LINE = "#d5dee0";
export function toPdf(s: Store, r: Report, h: Heading): Promise<Buffer> {
  const wide = r.columns.length > 6, fonts = join(s.migrationsFolder, "..", "fonts"), margin = 36;
  const doc = new PDFDocument({ size: "A4", layout: wide ? "landscape" : "portrait", margin, bufferPages: true, font: null as unknown as string, info: { Title: h.title, Author: h.shop } });
  for (const f of ["latin-400", "latin-700", "devanagari-400", "devanagari-700"]) doc.registerFont(f, readFileSync(join(fonts, f + ".ttf")));
  const done = new Promise<Buffer>((ok, bad) => { const all: Buffer[] = []; doc.on("data", (b: Buffer) => all.push(b)); doc.on("end", () => ok(Buffer.concat(all))); doc.on("error", bad); });
  const use = (t: string, bold: boolean, size: number) => doc.font(`${/[\u0900-\u097f]/.test(t) ? "devanagari" : "latin"}-${bold ? 700 : 400}`).fontSize(size);
  type Bit = { t: string; w: number };
  /** Breaks text into lines. Each word uses the font that has its letters, so one line can mix English and Nepali. */
  const lines = (text: string, width: number, bold: boolean, size: number): Bit[][] => text.split("\n").flatMap((p) => {
    const out: Bit[][] = [[]]; let used = 0;
    const measure = (t: string) => use(t, bold, size).widthOfString(t), space = measure("a a") - measure("aa");
    for (let t of p.split(/\s+/).filter(Boolean)) {
      while (measure(t) > width && t.length > 1) { let n = t.length - 1; while (n > 1 && measure(t.slice(0, n)) > width) n--; if (out.at(-1)!.length) out.push([]); out.at(-1)!.push({ t: t.slice(0, n), w: measure(t.slice(0, n)) }); t = t.slice(n); used = width; }
      const w = measure(t), gap = out.at(-1)!.length ? space : 0;
      if (used + gap + w > width && out.at(-1)!.length) { out.push([{ t, w }]); used = w; } else { out.at(-1)!.push({ t, w }); used += gap + w; }
    }
    return out;
  });
  const draw = (all: Bit[][], x: number, y: number, width: number, o: { bold?: boolean; size: number; right?: boolean; color?: string }) => {
    const gap = o.size * 0.26;
    all.forEach((bits, n) => { const full = bits.reduce((a, b) => a + b.w, 0) + gap * Math.max(0, bits.length - 1); let at = o.right ? x + width - full : x; for (const b of bits) { use(b.t, !!o.bold, o.size).fillColor(o.color ?? INK).text(b.t, at, y + n * o.size * 1.45, { lineBreak: false }); at += b.w + gap; } });
    return all.length * o.size * 1.45;
  };
  const pageWidth = doc.page.width - margin * 2, bottom = doc.page.height - margin - 16, size = wide ? 8 : 9, pad = 5;
  const weight = (c: Column) => ({ text: ["reason", "note", "medicine", "name", "customer", "supplier"].includes(c.key) ? 2 : 1.25, date: 1.4, money: 1.35, number: 0.8 })[c.type], sum = r.columns.reduce((a, c) => a + weight(c), 0), widths = r.columns.map((c) => (weight(c) / sum) * pageWidth);
  const show = (c: Column, v: Cell) => (v === null || v === undefined || v === "" ? "-" : c.type === "money" ? formatRs(Number(v)) : c.type === "date" ? `${formatBs(String(v), h.lang)}\n${v}` : String(word(h, c, v)));
  let y = margin;
  y += draw(lines(h.shop, pageWidth, true, 11), margin, y, pageWidth, { size: 11, bold: true, color: QUIET });
  y += draw(lines(h.title, pageWidth, true, 18), margin, y, pageWidth, { size: 18, bold: true, color: GREEN });
  y += draw(lines(h.period, pageWidth, false, 10), margin, y, pageWidth, { size: 10, color: QUIET }) + 10;
  const row = (values: string[], look: { bold?: boolean; head?: boolean }) => {
    const cells = values.map((v, i) => lines(v, widths[i]! - pad * 2, !!look.bold, size)), height = Math.max(1, ...cells.map((c) => c.length)) * size * 1.45 + pad * 2;
    if (!look.head && y + height > bottom) { doc.addPage(); y = margin; heading(); }
    if (look.head) doc.rect(margin, y, pageWidth, height).fill(GREEN);
    let x = margin; cells.forEach((c, i) => { draw(c, x + pad, y + pad, widths[i]! - pad * 2, { size, bold: !!look.bold, right: isNumber(r.columns[i]!), color: look.head ? "#ffffff" : INK }); x += widths[i]!; });
    y += height; doc.moveTo(margin, y).lineTo(margin + pageWidth, y).lineWidth(0.5).strokeColor(LINE).stroke();
  };
  const heading = () => row(r.columns.map((c) => say(h.lang, c.label)), { bold: true, head: true });
  heading();
  if (!r.rows.length) y += draw(lines(say(h.lang, "Nothing to show."), pageWidth, false, 10), margin + pad, y + 10, pageWidth, { size: 10 });
  for (const x of r.rows) row(r.columns.map((c) => show(c, x[c.key])), {});
  if (r.rows.length && Object.keys(r.totals).length) row(r.columns.map((c, i) => (c.key in r.totals ? show(c, r.totals[c.key]) : i === 0 ? say(h.lang, "Total") : "")), { bold: true });
  const pages = doc.bufferedPageRange().count;
  for (let i = 0; i < pages; i++) { doc.switchToPage(i); doc.page.margins.bottom = 0; draw(lines(`Arogya   ${i + 1} / ${pages}`, pageWidth, false, 8), margin, doc.page.height - margin - 4, pageWidth, { size: 8, right: true, color: QUIET }); }
  doc.end(); return done;
}
