export const percent = (rate: number | null) =>
  rate === null ? "—" : `${Math.round(rate * 1000) / 10}%`.replace(".0%", "%");
