import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { KennelBookerClient } from "../client.js";
import type { Config } from "../config.js";
import { calendarDate, fail, isoDate, ok, pagedNote, pagingShape } from "./shared.js";

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

/** The API refuses a window longer than this many days, both ends counted. */
const MAX_WINDOW_DAYS = 31;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Midnight UTC for a YYYY-MM-DD string, or undefined if it is not a real date. */
function parseDay(value: string): number | undefined {
  const [year = 0, month = 0, day = 0] = value.split("-").map(Number);
  const time = Date.UTC(year, month - 1, day);
  const parsed = new Date(time);

  return parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
    ? time
    : undefined;
}

/**
 * Check the window the same way the API does, so the common mistakes come back
 * as a plain explanation without a round trip. Returns a message, or
 * undefined when the window is fine.
 */
function windowProblem(from: string, to: string): string | undefined {
  const start = parseDay(from);
  const end = parseDay(to);

  if (start === undefined) return `from (${from}) is not a real calendar date. Use YYYY-MM-DD.`;
  if (end === undefined) return `to (${to}) is not a real calendar date. Use YYYY-MM-DD.`;

  if (end < start) {
    return `to (${to}) must be on or after from (${from}).`;
  }

  const days = Math.round((end - start) / DAY_MS) + 1;

  if (days > MAX_WINDOW_DAYS) {
    return (
      `The window from ${from} to ${to} is ${days} days, and list_additional_services ` +
      `accepts at most ${MAX_WINDOW_DAYS} days (both ends counted). Ask for a window of ` +
      `${MAX_WINDOW_DAYS} days or fewer; for a longer period, make one call per ` +
      `${MAX_WINDOW_DAYS}-day block.`
    );
  }

  return undefined;
}

export function registerAdditionalServiceTools(
  server: McpServer,
  client: KennelBookerClient,
  _config: Config
): void {
  server.registerTool(
    "list_additional_services",
    {
      title: "List additional services",
      description:
        "List the additional services scheduled in a date window. Additional " +
        "services are the extras a kennel attaches to a booking - a nail trim " +
        "on a boarding stay, a bath, a training top-up - each with its own date, " +
        "optional time, duration, assigned staff member and completed flag.\n\n" +
        "Use it for questions like \"what services are booked for next " +
        "Tuesday?\", \"who is assigned to what this week?\" or \"which services " +
        "are still to be done today?\". Pass the first and last day you care " +
        "about as `from` and `to`; for a single day, use the same date for both.\n\n" +
        "Only services that have a scheduled date inside the window are " +
        "returned, and the window is capped at 31 days (both ends counted). " +
        "Services on cancelled, provisional or incomplete bookings are " +
        "excluded, so what comes back is the live schedule. Prices and payment " +
        "detail are not included.\n\n" +
        "This is not a calendar or occupancy feed. Fetch the window you need " +
        "once, with a large page size, rather than calling repeatedly; for " +
        "follow-ups pass `updatedSince` to get only what has changed since " +
        "your last read.\n\n" +
        "Returns a paged envelope: page, pageSize, totalRecords, totalPages, " +
        "items, ordered by date, then time. Each item carries additionalServiceId, " +
        "serviceName, date (the kennel's local day), time (HH:mm, omitted if " +
        "none was set), duration (display text), assignedStaff, completed, " +
        "notes, the pet (petId, petName), the customer (customerId, " +
        "customerName), the booking (bookingId, bookingReference, bookingType, " +
        "bookingStatus) and updatedDate.",
      inputSchema: {
        from: calendarDate.describe("First day of the window, inclusive, as YYYY-MM-DD."),
        to: calendarDate.describe(
          "Last day of the window, inclusive, as YYYY-MM-DD. On or after `from`, " +
            "and no more than 31 days from it."
        ),
        updatedSince: isoDate
          .optional()
          .describe(
            "Only services changed on or after this moment. Use it for " +
              "follow-up reads instead of re-reading the whole window."
          ),
        completed: z
          .boolean()
          .optional()
          .describe(
            "true for only the services staff have marked done, false for only " +
              "those still to do. Omit for both."
          ),
        ...pagingShape,
      },
      annotations: { ...READ_ONLY, title: "List additional services" },
    },
    async (args) => {
      const problem = windowProblem(args.from, args.to);

      if (problem) return fail(new Error(problem));

      try {
        const payload = await client.get("/additional-services", {
          "request.from": args.from,
          "request.to": args.to,
          "request.updatedSince": args.updatedSince,
          "request.completed": args.completed,
          "request.page": args.page,
          "request.pageSize": args.pageSize,
        });

        // The items are already lean (nulls are omitted by the API), so there
        // is nothing to shape and KB_RAW_RESPONSES makes no difference here.
        return ok(payload, pagedNote(payload, "additional services"));
      } catch (error) {
        return fail(error);
      }
    }
  );
}
