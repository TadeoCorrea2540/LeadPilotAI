import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { createGoogleCalendar } = await import("@/lib/integrations/calendar/google");
const { CalendarError, eventIdFor } = await import("@/lib/integrations/calendar/types");
const { GOOGLE_TOKEN_URL } = await import("@/lib/integrations/google/oauth");

const SECRET = "refresh-token-never-echoed";
const CAL = "team@example.com";

/** In-memory stand-in for the Calendar v3 endpoints and the token endpoint. */
function fakeGoogle() {
  const events = new Map<string, Record<string, unknown>>();
  const busy: { start: string; end: string }[] = [];
  const calls: { method: string; path: string; body: unknown; auth: string | null }[] = [];
  const failNext: ({ status: number; body?: unknown } | "network")[] = [];
  let tokenStatus = 200;

  const json = (status: number, body?: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  const gError = (status: number, reason: string) =>
    json(status, {
      error: { code: status, message: `secret detail ${SECRET}`, errors: [{ reason }] },
    });

  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    if (url.href === GOOGLE_TOKEN_URL) {
      return tokenStatus === 200
        ? json(200, { access_token: "ya29.access" })
        : json(tokenStatus, {});
    }
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({
      method,
      path: decodeURIComponent(url.pathname) + url.search,
      body,
      auth: new Headers(init?.headers).get("authorization"),
    });
    const injected = failNext.shift();
    if (injected === "network") throw new TypeError("fetch failed");
    if (injected) return json(injected.status, injected.body);

    const path = decodeURIComponent(url.pathname);
    if (method === "POST" && path === "/calendar/v3/freeBusy") {
      return json(200, { calendars: { [CAL]: { busy } } });
    }
    let m: RegExpMatchArray | null;
    if (method === "POST" && path === `/calendar/v3/calendars/${CAL}/events`) {
      const b = body as { id: string };
      if (events.has(b.id)) return gError(409, "duplicate");
      events.set(b.id, b);
      return json(200, { ...b, htmlLink: `https://www.google.com/calendar/event?eid=${b.id}` });
    }
    if ((m = path.match(new RegExp(`^/calendar/v3/calendars/${CAL}/events/([^/]+)$`)))) {
      const id = m[1]!;
      if (!events.has(id)) return gError(404, "notFound");
      if (method === "PATCH") {
        events.set(id, { ...events.get(id), ...(body as object) });
        return json(200, events.get(id));
      }
      if (method === "DELETE") {
        events.delete(id);
        return new Response(null, { status: 204 });
      }
    }
    return json(400, {});
  });

  return {
    events,
    busy,
    calls,
    failNext,
    setTokenStatus: (s: number) => (tokenStatus = s),
    calendar: createGoogleCalendar({
      clientId: "client",
      clientSecret: "client-secret",
      refreshToken: SECRET,
      calendarId: CAL,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    }),
  };
}

const event = (id = eventIdFor("5f0c2b1e-8a4d-4c3b-9e2f-1a2b3c4d5e6f")) => ({
  eventId: id,
  title: "Intro call",
  description: "Booked in LeadPilot AI.",
  start: new Date("2027-01-05T15:00:00Z"),
  end: new Date("2027-01-05T15:30:00Z"),
  timeZone: "America/New_York",
  attendeeEmail: null,
});

async function errorOf(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return e as InstanceType<typeof CalendarError>;
  }
  throw new Error("expected a failure");
}

describe("eventIdFor", () => {
  it("is a stable base32hex id Google accepts", () => {
    const id = eventIdFor("5F0C2B1E-8A4D-4C3B-9E2F-1A2B3C4D5E6F");
    expect(id).toMatch(/^[a-v0-9]{5,1024}$/);
    expect(id).toBe(eventIdFor("5f0c2b1e-8a4d-4c3b-9e2f-1a2b3c4d5e6f"));
  });
});

describe("Google Calendar adapter", () => {
  it("reads busy intervals for the configured calendar", async () => {
    const g = fakeGoogle();
    g.busy.push({ start: "2027-01-05T14:00:00Z", end: "2027-01-05T15:00:00Z" });
    const busy = await g.calendar.freeBusy({
      start: new Date("2027-01-05T00:00:00Z"),
      end: new Date("2027-01-06T00:00:00Z"),
    });
    expect(busy).toEqual([
      { start: new Date("2027-01-05T14:00:00Z"), end: new Date("2027-01-05T15:00:00Z") },
    ]);
    expect(g.calls[0]).toMatchObject({
      method: "POST",
      path: "/calendar/v3/freeBusy",
      auth: "Bearer ya29.access",
      body: { items: [{ id: CAL }], timeMin: "2027-01-05T00:00:00.000Z" },
    });
  });

  it("creates the event under our id, without invites unless an attendee is allowed", async () => {
    const g = fakeGoogle();
    const created = await g.calendar.createEvent(event());
    expect(created.eventId).toBe(event().eventId);
    expect(created.htmlLink).toMatch(/^https:\/\//);
    expect(g.calls[0]!.path).toBe(`/calendar/v3/calendars/${CAL}/events?sendUpdates=none`);
    expect(g.calls[0]!.body).toMatchObject({
      id: event().eventId,
      summary: "Intro call",
      start: { dateTime: "2027-01-05T15:00:00.000Z", timeZone: "America/New_York" },
    });
    expect(g.calls[0]!.body).not.toHaveProperty("attendees");

    await g.calendar.createEvent({ ...event("lpabc123"), attendeeEmail: "dana@test.example" });
    expect(g.calls[1]!.path).toContain("sendUpdates=all");
    expect(g.calls[1]!.body).toMatchObject({ attendees: [{ email: "dana@test.example" }] });
  });

  it("treats a duplicate id as already created, so a repeat makes no second event", async () => {
    const g = fakeGoogle();
    await g.calendar.createEvent(event());
    await expect(g.calendar.createEvent(event())).resolves.toEqual({
      eventId: event().eventId,
      htmlLink: null,
    });
    expect(g.events.size).toBe(1);
  });

  it("reports an unknown outcome when the create may have happened", async () => {
    for (const fail of ["network", { status: 503 }, { status: 500 }] as const) {
      const g = fakeGoogle();
      g.failNext.push(fail);
      const error = await errorOf(g.calendar.createEvent(event()));
      expect(error).toBeInstanceOf(CalendarError);
      expect(error.kind).toBe("unknown_outcome");
    }
  });

  it("classifies definite failures without echoing response text or secrets", async () => {
    const cases = [
      [{ status: 401, body: { error: { errors: [{ reason: "authError" }] } } }, "auth"],
      [
        { status: 403, body: { error: { errors: [{ reason: "rateLimitExceeded" }] } } },
        "rate_limited",
      ],
      [{ status: 429, body: {} }, "rate_limited"],
      [
        { status: 400, body: { error: { message: SECRET, errors: [{ reason: "invalid" }] } } },
        "invalid",
      ],
    ] as const;
    for (const [fail, kind] of cases) {
      const g = fakeGoogle();
      g.failNext.push(fail);
      const error = await errorOf(g.calendar.createEvent(event()));
      expect(error.kind).toBe(kind);
      expect(error.message).not.toContain(SECRET);
    }
  });

  it("fails as auth, before calling the calendar, when the token can't be refreshed", async () => {
    const g = fakeGoogle();
    g.setTokenStatus(400);
    const error = await errorOf(g.calendar.createEvent(event()));
    expect(error.kind).toBe("auth");
    expect(g.calls).toHaveLength(0);
  });

  it("moves an event and retries only transient move failures", async () => {
    const g = fakeGoogle();
    await g.calendar.createEvent(event());
    await g.calendar.moveEvent(event().eventId, {
      start: new Date("2027-01-06T15:00:00Z"),
      end: new Date("2027-01-06T15:30:00Z"),
      timeZone: "America/New_York",
    });
    expect(g.calls.at(-1)).toMatchObject({ method: "PATCH" });
    expect(g.events.get(event().eventId)).toMatchObject({
      start: { dateTime: "2027-01-06T15:00:00.000Z" },
    });
    g.failNext.push("network");
    const error = await errorOf(
      g.calendar.moveEvent(event().eventId, {
        start: new Date(),
        end: new Date(),
        timeZone: "UTC",
      }),
    );
    expect(error.transient).toBe(true);
  });

  it("cancels idempotently: an event already gone counts as done", async () => {
    const g = fakeGoogle();
    await g.calendar.createEvent(event());
    await g.calendar.cancelEvent(event().eventId);
    expect(g.events.size).toBe(0);
    await expect(g.calendar.cancelEvent(event().eventId)).resolves.toBeUndefined();
    g.failNext.push({ status: 410, body: {} });
    await expect(g.calendar.cancelEvent("lpgone")).resolves.toBeUndefined();
  });
});
