export const count = (n: number) => n.toLocaleString("en-US");

/** 0.375 → "38%"; values under 1% (but above 0) read "<1%". */
export function share(ratio: number): string {
  if (ratio > 0 && ratio < 0.005) return "<1%";
  return `${Math.round(ratio * 100)}%`;
}
