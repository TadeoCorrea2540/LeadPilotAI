import { describe, expect, it } from "vitest";
import {
  acquisition,
  axisTicks,
  funnel,
  kpis,
  qualificationSplit,
  scoreDistribution,
  sources,
  type LeadRow,
} from "@/lib/analytics/metrics";
import {
  bucketStart,
  bucketStarts,
  dateInZone,
  parseRange,
  periodLabel,
  startOfDate,
} from "@/lib/analytics/period";

const NOW = new Date("2026-12-16T15:00:00Z"); // 10:00 in New York
const NY = "America/New_York";

describe("periods", () => {
  it("converts dates and day starts in the workspace time zone, across DST", () => {
    expect(dateInZone(new Date("2026-12-16T03:00:00Z"), NY)).toBe("2026-12-15");
    expect(startOfDate("2026-12-16", NY).toISOString()).toBe("2026-12-16T05:00:00.000Z");
    expect(startOfDate("2026-07-01", NY).toISOString()).toBe("2026-07-01T04:00:00.000Z");
    // The day clocks change: still the local midnight.
    expect(startOfDate("2026-11-01", NY).toISOString()).toBe("2026-11-01T04:00:00.000Z");
    expect(startOfDate("2026-12-16", "Asia/Kolkata").toISOString()).toBe(
      "2026-12-15T18:30:00.000Z",
    );
  });

  it("presets cover N whole days up to now, compared with the same span before", () => {
    const { period, notice } = parseRange({ range: "7" }, NOW, NY);
    expect(notice).toBeNull();
    expect(period).toMatchObject({ fromDate: "2026-12-10", toDate: "2026-12-16", days: 7 });
    expect(period.from.toISOString()).toBe("2026-12-10T05:00:00.000Z");
    expect(period.to).toEqual(NOW);
    expect(period.prevFrom.toISOString()).toBe("2026-12-03T05:00:00.000Z");
    // Same elapsed point: 7 days before now.
    expect(period.prevTo.toISOString()).toBe("2026-12-09T15:00:00.000Z");
    expect(period.bucket).toBe("day");
    expect(periodLabel(period)).toBe("Last 7 days");
  });

  it("defaults to 30 days and picks weekly buckets for 90", () => {
    expect(parseRange({}, NOW, NY).period).toMatchObject({ key: "30", days: 30, bucket: "day" });
    expect(parseRange({ range: "365" }, NOW, NY).period.key).toBe("30");
    expect(parseRange({ range: "90" }, NOW, NY).period.bucket).toBe("week");
  });

  it("accepts valid custom ranges and explains invalid ones", () => {
    const ok = parseRange({ range: "custom", from: "2026-11-01", to: "2026-11-30" }, NOW, NY);
    expect(ok.notice).toBeNull();
    expect(ok.period).toMatchObject({ key: "custom", days: 30 });
    expect(ok.period.to.toISOString()).toBe("2026-12-01T05:00:00.000Z");
    expect(ok.period.prevFrom.toISOString()).toBe("2026-10-02T04:00:00.000Z");
    expect(periodLabel(ok.period)).toBe("Nov 1 – Nov 30, 2026");

    const cases: [Record<string, string>, RegExp][] = [
      [{ from: "2026-12-10", to: "2026-12-01" }, /start date is after/],
      [{ from: "2026-12-01", to: "2026-12-20" }, /in the future/],
      [{ from: "2025-01-01", to: "2026-12-01" }, /limited to 366 days/],
      [{ from: "2026-02-30", to: "2026-03-01" }, /Pick a start/],
      [{ from: "nope" }, /Pick a start/],
    ];
    for (const [params, message] of cases) {
      const r = parseRange({ range: "custom", ...params }, NOW, NY);
      expect(r.notice).toMatch(message);
      expect(r.period.key).toBe("30");
    }
  });

  it("falls back to UTC for an unknown time zone", () => {
    expect(parseRange({}, NOW, "Mars/Olympus").period.timeZone).toBe("UTC");
  });

  it("builds Monday weeks and month buckets", () => {
    expect(bucketStart("2026-12-16", "week")).toBe("2026-12-14");
    expect(bucketStart("2026-12-13", "week")).toBe("2026-12-07");
    expect(bucketStart("2026-12-16", "month")).toBe("2026-12-01");
    expect(bucketStarts({ fromDate: "2026-10-30", toDate: "2027-01-02", bucket: "month" })).toEqual(
      ["2026-10-01", "2026-11-01", "2026-12-01", "2027-01-01"],
    );
  });
});

let n = 0;
const lead = (receivedAt: string, extra: Partial<LeadRow> = {}): LeadRow => ({
  id: `lead-${++n}`,
  receivedAt,
  source: "form",
  qualification: "unscored",
  aiScore: null,
  stage: "new",
  ...extra,
});

describe("KPIs", () => {
  const { period } = parseRange({ range: "7" }, NOW, NY);
  // Current: Dec 10 05:00Z – now. Previous: Dec 3 05:00Z – Dec 9 15:00Z.
  const current = [
    lead("2026-12-10T06:00:00Z", { qualification: "hot", aiScore: 90 }),
    lead("2026-12-12T12:00:00Z", { qualification: "warm", aiScore: 70 }),
    lead("2026-12-14T12:00:00Z", { qualification: "cold", aiScore: 40 }),
    lead("2026-12-16T14:59:00Z", { qualification: "needs_review", aiScore: 55 }),
    lead("2026-12-15T12:00:00Z"),
    lead("2026-12-15T13:00:00Z"),
  ];
  const previous = [
    lead("2026-12-03T06:00:00Z", { qualification: "hot", aiScore: 85 }),
    lead("2026-12-04T06:00:00Z", { qualification: "cold", aiScore: 35 }),
    lead("2026-12-05T06:00:00Z", { qualification: "cold", aiScore: 45 }),
    lead("2026-12-06T06:00:00Z", { qualification: "warm", aiScore: 65 }),
    lead("2026-12-09T14:00:00Z", { qualification: "cold", aiScore: 50 }),
  ];
  // After the comparison cut-off (Dec 9 15:00Z) and before the period: in neither.
  const gap = [lead("2026-12-09T20:00:00Z", { qualification: "hot", aiScore: 99 })];
  const input = {
    period,
    leads: [...current, ...previous, ...gap],
    appointments: [
      { createdAt: "2026-12-11T00:00:00Z", status: "confirmed" },
      { createdAt: "2026-12-11T00:00:00Z", status: "proposed" },
      { createdAt: "2026-12-12T00:00:00Z", status: "cancelled" },
      { createdAt: "2026-12-13T00:00:00Z", status: "rescheduled" },
    ],
    executions: [
      { startedAt: "2026-12-11T00:00:00Z", status: "succeeded" },
      { startedAt: "2026-12-11T00:00:00Z", status: "succeeded" },
      { startedAt: "2026-12-11T00:00:00Z", status: "failed" },
      { startedAt: "2026-12-16T14:00:00Z", status: "running" },
    ],
    pendingApprovals: 3,
    dataSince: "2026-11-01T00:00:00Z",
  };
  const byKey = (list: ReturnType<typeof kpis>) => Object.fromEntries(list.map((k) => [k.key, k]));

  it("counts only the period, with changes against the previous period", () => {
    const k = byKey(kpis(input));
    expect(k.leads).toMatchObject({ value: 6, hint: "Received in this period" });
    expect(k.leads!.comparison).toEqual({
      kind: "delta",
      delta: { kind: "percent", value: 20, direction: "up", tone: "good" },
    });
    expect(k.qualified!.value).toBe(2);
    expect(k.qualified!.hint).toBe("33% of leads received");
    // 2 vs 2 qualified → flat, shown as neutral.
    expect(k.qualified!.comparison).toMatchObject({
      delta: { value: 0, direction: "flat", tone: "neutral" },
    });
    // (90+70+40+55)/4 = 63.75 → 63.8, but 4 scored leads is too few to compare.
    expect(k.avg_score!.value).toBe(63.8);
    expect(k.avg_score!.comparison).toEqual({
      kind: "unavailable",
      reason: "Too little data to compare",
    });
    const more = byKey(
      kpis({ ...input, leads: [...input.leads, lead("2026-12-15T09:00:00Z", { aiScore: 65 })] }),
    );
    // (90+70+40+55+65)/5 = 64 vs previous (85+35+45+65+50)/5 = 56.
    expect(more.avg_score!.comparison).toMatchObject({
      delta: { kind: "points", value: 8, tone: "good" },
    });
    expect(k.meetings!.value).toBe(2);
    expect(k.workflows).toMatchObject({ value: 4, hint: "67% succeeded" });
    expect(k.approvals).toMatchObject({ value: 3, comparison: null });
  });

  it("hides comparisons without enough data in the previous period", () => {
    const k = byKey(kpis(input));
    // 0 meetings and 0 runs last period: below the minimum basis.
    expect(k.meetings!.comparison).toEqual({
      kind: "unavailable",
      reason: "Too little data to compare",
    });
    expect(k.workflows!.comparison).toMatchObject({ kind: "unavailable" });
  });

  it("hides comparisons when stored data starts inside the previous period", () => {
    const k = byKey(kpis({ ...input, dataSince: "2026-12-05T00:00:00Z" }));
    expect(k.leads!.comparison).toEqual({
      kind: "unavailable",
      reason: "Not enough history to compare",
    });
    const empty = byKey(kpis({ ...input, leads: [], dataSince: null }));
    expect(empty.leads).toMatchObject({ value: 0 });
    expect(empty.avg_score).toMatchObject({ value: null, hint: "No scored leads" });
    expect(empty.qualified!.hint).toBe("No leads in this period");
  });

  it("marks a drop in a good-when-higher metric as bad", () => {
    const k = byKey(kpis({ ...input, leads: [...current.slice(0, 4), ...previous] }));
    expect(k.leads!.comparison).toMatchObject({
      delta: { value: -20, direction: "down", tone: "bad" },
    });
  });
});

describe("charts", () => {
  const { period } = parseRange({ range: "7" }, NOW, NY);

  it("buckets acquisition by local day, including empty days", () => {
    const points = acquisition(
      [
        // 01:00 UTC on Dec 11 is still Dec 10 in New York.
        lead("2026-12-11T01:00:00Z", { qualification: "hot" }),
        lead("2026-12-11T12:00:00Z"),
        lead("2026-12-01T12:00:00Z"), // outside the period
      ],
      period,
    );
    expect(points).toHaveLength(7);
    expect(points[0]).toEqual({ start: "2026-12-10", label: "Dec 10", leads: 1, qualified: 1 });
    expect(points[1]).toMatchObject({ start: "2026-12-11", leads: 1, qualified: 0 });
    expect(points.reduce((s, p) => s + p.leads, 0)).toBe(2);
  });

  it("splits qualified from not qualified and pending", () => {
    const split = qualificationSplit([
      lead("x", { qualification: "hot" }),
      lead("x", { qualification: "warm" }),
      lead("x", { qualification: "warm" }),
      lead("x", { qualification: "cold" }),
      lead("x", { qualification: "needs_review" }),
      lead("x"),
    ]);
    expect(split.total).toBe(6);
    expect(split.parts.map((p) => [p.key, p.count])).toEqual([
      ["qualified", 3],
      ["not_qualified", 1],
      ["needs_review", 1],
      ["unscored", 1],
    ]);
    expect(split.parts[0]).toMatchObject({ share: 0.5, detail: "1 hot · 2 warm" });
    expect(qualificationSplit([]).parts.every((p) => p.share === 0)).toBe(true);
  });

  it("ranks sources by count", () => {
    expect(
      sources([
        lead("x", { source: "csv" }),
        lead("x", { source: "form" }),
        lead("x", { source: "form" }),
        lead("x", { source: "gmail" }),
      ]),
    ).toEqual([
      { source: "form", count: 2, share: 0.5 },
      { source: "csv", count: 1, share: 0.25 },
      { source: "gmail", count: 1, share: 0.25 },
    ]);
  });

  it("counts how far each lead got, including lost leads", () => {
    const leads = [
      lead("x", { id: "a", stage: "won" }),
      lead("x", { id: "b", stage: "lost" }),
      lead("x", { id: "c", stage: "lost" }),
      lead("x", { id: "d", stage: "contacted" }),
      lead("x", { id: "e", stage: "new" }),
    ];
    const steps = funnel(leads, [
      { leadId: "b", toStage: "qualified" },
      { leadId: "b", toStage: "contacted" },
      { leadId: "b", toStage: "lost" },
      { leadId: "c", toStage: "researching" },
      { leadId: "c", toStage: "lost" },
      { leadId: "zzz", toStage: "won" }, // another lead: ignored
    ]);
    expect(steps.map((s) => [s.label, s.count])).toEqual([
      ["Received", 5],
      ["Qualified", 3],
      ["Contacted", 3],
      ["Meeting scheduled", 1],
      ["Won", 1],
    ]);
    expect(steps[0]!.fromPrevious).toBeNull();
    expect(steps[1]).toMatchObject({ fromPrevious: 0.6, ofTotal: 0.6 });
    expect(steps[3]!.fromPrevious).toBeCloseTo(1 / 3);
    expect(funnel([], []).every((s) => s.count === 0)).toBe(true);
  });

  it("bins scores by tens with 100 in the last bin", () => {
    const bins = scoreDistribution([
      lead("x", { aiScore: 0 }),
      lead("x", { aiScore: 59 }),
      lead("x", { aiScore: 60 }),
      lead("x", { aiScore: 100 }),
      lead("x", { aiScore: 95 }),
      lead("x"),
    ]);
    expect(bins).toHaveLength(10);
    expect(bins.map((b) => b.count)).toEqual([1, 0, 0, 0, 0, 1, 1, 0, 0, 2]);
    expect(bins[9]).toMatchObject({ label: "90–100", from: 90, to: 100 });
  });
});

describe("axis ticks", () => {
  it("uses round steps from zero", () => {
    expect(axisTicks(0)).toEqual([0, 1]);
    expect(axisTicks(1)).toEqual([0, 1]);
    expect(axisTicks(3)).toEqual([0, 1, 2, 3]);
    expect(axisTicks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(axisTicks(11)).toEqual([0, 5, 10, 15]);
    expect(axisTicks(37)).toEqual([0, 10, 20, 30, 40]);
    expect(axisTicks(145)).toEqual([0, 50, 100, 150]);
  });
});
