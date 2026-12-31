import { useRef, useState, type KeyboardEvent } from "react";

export interface Point { key: string; label: string; short: string; value: number }
/** Round numbers for the scale: 1, 2 or 5 times a power of ten. */
function ticks(min: number, max: number): number[] {
  const span = Math.max(1, max - min), rough = span / 4, power = 10 ** Math.floor(Math.log10(rough)), step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough)!;
  const out: number[] = []; for (let v = Math.floor(min / step) * step; v < max + step; v += step) out.push(v);
  return out;
}
/** Short amounts for the scale: 500, 2k, 1.5 lakh. */
export const axisText = (t: (s: string, p?: Record<string, string | number>) => string) => (paisa: number) => { const v = paisa / 100, a = Math.abs(v); return a >= 100_000 ? t("{n} lakh", { n: +(v / 100_000).toFixed(1) }) : a >= 1000 ? t("{n}k", { n: +(v / 1000).toFixed(1) }) : String(+v.toFixed(1)); };
/** One bar for each day or month. Point at a bar, or use the arrow keys, to read it. The table below has the same numbers. */
export function Columns({ points, format, axis, label }: { points: Point[]; format: (v: number) => string; axis: (v: number) => string; label: string }) {
  const [at, setAt] = useState<number | null>(null), box = useRef<HTMLDivElement>(null), scale = ticks(Math.min(0, ...points.map((p) => p.value)), Math.max(0, ...points.map((p) => p.value)));
  const low = scale[0]!, high = scale.at(-1)!, y = (v: number) => ((v - low) / (high - low)) * 100, every = Math.ceil(points.length / 5), now = at === null ? null : points[at];
  const keys = (e: KeyboardEvent) => { const go = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (go) { e.preventDefault(); setAt((i) => Math.max(0, Math.min(points.length - 1, i === null ? (go > 0 ? 0 : points.length - 1) : i + go))); } else if (e.key === "Escape") setAt(null); };
  return <figure className="m-0 flex gap-2" aria-label={label}>
    <div className="relative h-56 w-14 shrink-0 text-right text-[13px] text-muted tabular-nums" aria-hidden>{scale.map((v) => <span key={v} className="absolute right-0 translate-y-1/2" style={{ bottom: `${y(v)}%` }}>{axis(v)}</span>)}</div>
    <div className="min-w-0 flex-1 pr-2"><div ref={box} role="group" aria-roledescription="chart" aria-label={label} tabIndex={0} onKeyDown={keys} onBlur={() => setAt(null)} onPointerLeave={() => setAt(null)} className="relative h-56">
      {scale.map((v) => <div key={v} aria-hidden className={`absolute inset-x-0 border-t ${v === 0 ? "border-line-strong" : "border-line"}`} style={{ bottom: `${y(v)}%` }} />)}
      <div className="absolute inset-0 flex" aria-hidden>{points.map((p, i) => <div key={p.key} data-bar className={`relative h-full min-w-0 flex-1 ${at === i ? "bg-primary-soft" : ""}`} onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)}>
        {p.value !== 0 && <div className={`absolute left-1/2 w-[calc(100%-2px)] max-w-6 -translate-x-1/2 ${p.value > 0 ? "rounded-t-[4px] bg-primary" : "rounded-b-[4px] bg-chart-minus"}`} style={{ bottom: `${y(Math.min(0, p.value))}%`, height: `max(2px, ${Math.abs(y(p.value) - y(0))}%)` }} />}</div>)}</div>
      <div role="status" className="contents">{now && <p className="pointer-events-none absolute -top-2 z-10 rounded-control border border-line bg-white px-3 py-2 text-sm whitespace-nowrap shadow-float" style={at! < points.length / 2 ? { left: `${((at! + 1) / points.length) * 100}%` } : { right: `${(1 - at! / points.length) * 100}%` }}><strong className="tabular-nums">{format(now.value)}</strong><br />{now.label}</p>}</div>
    </div><div className="relative mt-1 h-5 text-[13px] text-muted" aria-hidden>{points.map((p, i) => i % every === 0 && <span key={p.key} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `clamp(16px, ${((i + 0.5) / points.length) * 100}%, 100% - 16px)` }}>{p.short}</span>)}</div></div></figure>;
}
/** A ranked list with the amount written beside every bar. The combined "other" row has no bar, because it would shrink the rest. */
export function Bars({ points, format, label }: { points: Point[]; format: (v: number) => string; label: string }) {
  const max = Math.max(1, ...points.filter((p) => p.key !== "other").map((p) => Math.abs(p.value)));
  return <ul aria-label={label} className="flex flex-col gap-3">{points.map((p) => <li key={p.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 text-sm sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_7.5rem] sm:items-center"><span className="break-words">{p.label}</span>
    <span aria-hidden className="col-span-2 row-start-2 mt-1 block h-4 sm:col-span-1 sm:row-start-auto sm:mt-0"><span className={`block h-full rounded-r-[4px] ${p.value < 0 ? "bg-chart-minus" : "bg-primary"}`} style={{ width: p.value && p.key !== "other" ? `max(2px, ${(Math.abs(p.value) / max) * 100}%)` : 0 }} /></span><strong className="col-start-2 row-start-1 text-right tabular-nums sm:col-start-3">{format(p.value)}</strong></li>)}</ul>;
}
