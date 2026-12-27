/** All money is whole paisa. Never use fractions of a paisa. */

/** Price of `units` loose units from a pack price. Rounds down once per line, so it can never pass MRP. */
export function linePrice(packPaisa: number, units: number, unitsPerPack: number): number {
  return Math.floor((packPaisa * units) / unitsPerPack);
}

/** Cost of `units` from a batch whose full cost and size are known. */
export function lineCost(costTotalPaisa: number, units: number, unitsReceived: number): number {
  return unitsReceived === 0 ? 0 : Math.round((costTotalPaisa * units) / unitsReceived);
}

/** Share a whole amount in proportion to weights. The parts always add up to the amount. */
export function allocate(amount: number, weights: number[]): number[] {
  const total = weights.reduce((a, b) => a + b, 0);
  if (amount === 0 || weights.length === 0) return weights.map(() => 0);
  const w = total === 0 ? weights.map(() => 1) : weights;
  const sum = total === 0 ? weights.length : total;
  const parts = w.map((x) => Math.floor((amount * x) / sum));
  let left = amount - parts.reduce((a, b) => a + b, 0);
  const order = w
    .map((x, i) => ({ i, rest: (((amount * x) % sum) + sum) % sum }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (let k = 0; left > 0; k++, left--) parts[order[k % order.length]!.i]! += 1;
  return parts;
}

/** Refund for this return, given all units returned so far including this one. */
export function refundFor(netPaisa: number, sold: number, returnedIncludingThis: number, alreadyRefunded: number): number {
  return Math.floor((netPaisa * returnedIncludingThis) / sold) - alreadyRefunded;
}

/** Rs 1,25,000.00 */
export function formatRs(paisa: number): string {
  const abs = Math.abs(paisa);
  const rupees = String(Math.floor(abs / 100));
  const head = rupees.slice(0, -3);
  const grouped = head ? head.replace(/\B(?=(\d{2})+$)/g, ",") + "," + rupees.slice(-3) : rupees;
  return `${paisa < 0 ? "-" : ""}Rs ${grouped}.${String(abs % 100).padStart(2, "0")}`;
}

/** Plain number for CSV and input boxes: 1250.50 */
export function paisaToText(paisa: number): string {
  const abs = Math.abs(paisa);
  return `${paisa < 0 ? "-" : ""}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** "1,250.5" becomes 125050. Returns null when it is not a valid amount. */
export function parseRs(text: string): number | null {
  const m = /^(\d{1,9})?(?:\.(\d{1,2}))?$/.exec(text.replace(/[,\s]/g, ""));
  if (!m || (m[1] === undefined && m[2] === undefined)) return null;
  return Number(m[1] ?? 0) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}
