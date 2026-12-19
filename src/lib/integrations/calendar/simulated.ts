import type { CalendarAdapter } from "./types";

/** No external calendar: the database's own bookings are the only busy times. */
export const simulatedCalendar: CalendarAdapter = {
  name: "simulated",
  simulated: true,
  async freeBusy() {
    return [];
  },
  async createEvent(event) {
    return { eventId: event.eventId, htmlLink: null };
  },
  async moveEvent() {},
  async cancelEvent() {},
};
