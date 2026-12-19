import { describe, expect, it } from "vitest";
import { monthGrid, viewRange, weekDays } from "@/lib/calendar/grid";
import { nextWorkday, slotsForDay } from "@/lib/calendar/slots";
import { isDate, minutesInZone, startOfWeek, zonedInstant } from "@/lib/calendar/time";

describe("zonedInstant", () => {
  it("turns a wall-clock time into the right instant, across DST", () => {
    expect(zonedInstant("2027-01-05", 9 * 60, "America/New_York").toISOString()).toBe(
      "2027-01-05T14:00:00.000Z",
    );
    expect(zonedInstant("2027-07-06", 9 * 60, "America/New_York").toISOString()).toBe(
      "2027-07-06T13:00:00.000Z",
    );
    // The day DST starts (Mar 14, 2027 in the US).
    expect(zonedInstant("2027-03-14", 12 * 60, "America/New_York").toISOString()).toBe(
      "2027-03-14T16:00:00.000Z",
    );
    expect(zonedInstant("2027-01-05", 0, "Asia/Kolkata").toISOString()).toBe(
      "2027-01-04T18:30:00.000Z",
    );
    expect(minutesInZone(new Date("2027-01-05T14:00:00Z"), "America/New_York")).toBe(9 * 60);
  });

  it("validates dates", () => {
    expect(isDate("2027-02-28")).toBe(true);
    expect(isDate("2027-02-30")).toBe(false);
    expect(isDate("27-02-01")).toBe(false);
  });
});

describe("slotsForDay", () => {
  const base = {
    date: "2027-01-05",
    timeZone: "America/New_York",
    durationMinutes: 30,
    busy: [],
    now: new Date("2027-01-01T00:00:00Z"),
  };

  it("offers 30-minute steps inside 9–17 in the workspace zone", () => {
    const slots = slotsForDay(base);
    expect(slots).toHaveLength(16);
    expect(slots[0]!.start.toISOString()).toBe("2027-01-05T14:00:00.000Z");
    expect(slots.at(-1)!.end.toISOString()).toBe("2027-01-05T22:00:00.000Z");
    expect(slotsForDay({ ...base, durationMinutes: 60 })).toHaveLength(15);
  });

  it("skips busy times, the past and weekends", () => {
    const busy = [
      { start: new Date("2027-01-05T14:15:00Z"), end: new Date("2027-01-05T15:00:00Z") },
    ];
    const starts = slotsForDay({ ...base, busy }).map((s) => s.start.toISOString());
    expect(starts).not.toContain("2027-01-05T14:00:00.000Z");
    expect(starts).not.toContain("2027-01-05T14:30:00.000Z");
    expect(starts[0]).toBe("2027-01-05T15:00:00.000Z");

    // 10:50 local now: 11:00 is within the 15-minute lead time, 11:30 is first.
    const now = new Date("2027-01-05T15:50:00Z");
    expect(slotsForDay({ ...base, now })[0]!.start.toISOString()).toBe("2027-01-05T16:30:00.000Z");
    expect(slotsForDay({ ...base, date: "2027-01-09" })).toEqual([]);
  });

  it("starts the picker on a weekday", () => {
    expect(nextWorkday("UTC", new Date("2027-01-09T12:00:00Z"))).toBe("2027-01-11");
    expect(nextWorkday("UTC", new Date("2027-01-05T12:00:00Z"))).toBe("2027-01-05");
  });
});

describe("calendar grid", () => {
  it("weeks start on Monday", () => {
    expect(startOfWeek("2027-01-10")).toBe("2027-01-04");
    expect(weekDays("2027-01-06")).toEqual([
      "2027-01-04",
      "2027-01-05",
      "2027-01-06",
      "2027-01-07",
      "2027-01-08",
      "2027-01-09",
      "2027-01-10",
    ]);
  });

  it("a month grid covers the whole month in full weeks", () => {
    const weeks = monthGrid("2027-02-15");
    expect(weeks[0]![0]).toBe("2027-02-01");
    expect(weeks.at(-1)![6]).toBe("2027-02-28");
    expect(weeks).toHaveLength(4);
    const jan = monthGrid("2027-01-20");
    expect(jan[0]![0]).toBe("2026-12-28");
    expect(jan.at(-1)![6]).toBe("2027-01-31");
  });

  it("previous and next move by the view's length", () => {
    expect(viewRange("month", "2027-01-31")).toMatchObject({
      prev: "2026-12-01",
      next: "2027-02-01",
    });
    expect(viewRange("week", "2027-01-06")).toMatchObject({
      from: "2027-01-04",
      to: "2027-01-10",
      prev: "2026-12-28",
      next: "2027-01-11",
    });
    expect(viewRange("agenda", "2027-01-06")).toMatchObject({
      to: "2027-01-19",
      next: "2027-01-20",
    });
  });
});
