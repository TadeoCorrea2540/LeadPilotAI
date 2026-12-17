import { describe, expect, it } from "vitest";
import {
  applyMove,
  groupByStage,
  pipelineStats,
  stageSince,
  timeInStage,
  type BoardLead,
} from "@/lib/pipeline/board";
import {
  asksForReason,
  isPipelineStage,
  neighborStage,
  PIPELINE_STAGES,
} from "@/lib/pipeline/stages";

const lead = (id: string, over: Partial<BoardLead> = {}): BoardLead => ({
  id,
  name: id,
  company: null,
  qualification: "warm",
  score: 70,
  stage: "new",
  receivedAt: "2026-12-01T00:00:00Z",
  stageSince: "2026-12-01T00:00:00Z",
  ...over,
});

describe("stages", () => {
  it("has the seven stages in board order", () => {
    expect(PIPELINE_STAGES).toEqual([
      "new",
      "researching",
      "qualified",
      "contacted",
      "meeting_scheduled",
      "won",
      "lost",
    ]);
    expect(isPipelineStage("won")).toBe(true);
    expect(isPipelineStage("teleported")).toBe(false);
    expect(isPipelineStage(3)).toBe(false);
  });

  it("finds the neighboring column for keyboard moves", () => {
    expect(neighborStage("new", -1)).toBeNull();
    expect(neighborStage("new", 1)).toBe("researching");
    expect(neighborStage("won", 1)).toBe("lost");
    expect(neighborStage("lost", 1)).toBeNull();
  });

  it("asks why only when a lead is lost", () => {
    expect(PIPELINE_STAGES.filter(asksForReason)).toEqual(["lost"]);
  });
});

describe("board", () => {
  it("knows when each lead entered its current stage", () => {
    const leads = [
      { id: "a", stage: "qualified", receivedAt: "2026-12-01T00:00:00Z" },
      { id: "b", stage: "new", receivedAt: "2026-12-02T00:00:00Z" },
    ];
    const since = stageSince(leads, [
      { leadId: "a", toStage: "qualified", createdAt: "2026-12-03T00:00:00Z" },
      { leadId: "a", toStage: "contacted", createdAt: "2026-12-04T00:00:00Z" },
      { leadId: "a", toStage: "qualified", createdAt: "2026-12-05T00:00:00Z" },
      { leadId: "b", toStage: "researching", createdAt: "2026-12-06T00:00:00Z" },
    ]);
    // a moved back into Qualified on the 5th; b's event is for another stage.
    expect(since.get("a")).toBe("2026-12-05T00:00:00Z");
    expect(since.get("b")).toBe("2026-12-02T00:00:00Z");
  });

  it("groups cards per column, best score first, unscored last", () => {
    const columns = groupByStage([
      lead("low", { score: 40 }),
      lead("none", { score: null }),
      lead("high", { score: 90 }),
      lead("won", { stage: "won" }),
    ]);
    expect(columns.new.map((l) => l.id)).toEqual(["high", "low", "none"]);
    expect(columns.won.map((l) => l.id)).toEqual(["won"]);
    expect(columns.lost).toEqual([]);
    expect(Object.keys(columns)).toEqual([...PIPELINE_STAGES]);
  });

  it("applies a move without touching the qualification or other leads", () => {
    const before = [lead("a", { qualification: "hot", score: 91 }), lead("b")];
    const after = applyMove(before, { leadId: "a", to: "lost", at: "2026-12-10T00:00:00Z" });
    expect(after[0]).toMatchObject({
      stage: "lost",
      stageSince: "2026-12-10T00:00:00Z",
      qualification: "hot",
      score: 91,
    });
    expect(after[1]).toBe(before[1]);
    // Same stage: nothing changes.
    expect(applyMove(before, { leadId: "b", to: "new", at: "x" })[1]).toBe(before[1]);
  });
});

describe("pipeline stats", () => {
  const now = new Date("2026-12-16T12:00:00Z");

  it("counts open, won and lost, win rate and median time to win", () => {
    const leads = [
      lead("o1"),
      lead("o2", { stage: "meeting_scheduled" }),
      lead("w1", { stage: "won", receivedAt: "2026-12-01T00:00:00Z" }),
      lead("w2", { stage: "won", receivedAt: "2026-12-01T00:00:00Z" }),
      lead("w3", { stage: "won", receivedAt: "2026-12-01T00:00:00Z" }),
      lead("l1", { stage: "lost" }),
    ];
    const stats = pipelineStats(
      leads,
      [
        { leadId: "w1", toStage: "won", createdAt: "2026-12-03T00:00:00Z" },
        { leadId: "w2", toStage: "won", createdAt: "2026-12-11T00:00:00Z" },
        { leadId: "w3", toStage: "won", createdAt: "2026-12-05T00:00:00Z" },
        { leadId: "l1", toStage: "lost", createdAt: "2026-12-08T00:00:00Z" },
      ],
      now,
    );
    expect(stats).toEqual({
      open: 2,
      won: 3,
      lost: 1,
      winRate: 0.75,
      medianDaysToWin: 4, // 2, 4 and 10 days
      movesLast7Days: 1, // only the 11th: the window starts Dec 9, 12:00
    });
  });

  it("says nothing it can't know: no closes, no wins without a recorded move", () => {
    expect(pipelineStats([lead("a")], [], now)).toMatchObject({
      winRate: null,
      medianDaysToWin: null,
    });
    // Won with no event (e.g. imported as won): counted, but no time to win.
    expect(pipelineStats([lead("w", { stage: "won" })], [], now)).toMatchObject({
      won: 1,
      winRate: 1,
      medianDaysToWin: null,
    });
  });

  it("formats time in stage", () => {
    expect(timeInStage("2026-12-16T01:00:00Z", now)).toBe("Today");
    expect(timeInStage("2026-12-15T11:00:00Z", now)).toBe("1 day");
    expect(timeInStage("2026-11-16T12:00:00Z", now)).toBe("30 days");
    expect(timeInStage("2026-08-01T00:00:00Z", now)).toBe("4 mo");
  });
});
