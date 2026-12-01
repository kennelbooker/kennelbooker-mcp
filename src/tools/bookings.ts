import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { KennelBookerClient } from "../client.js";
import type { Config } from "../config.js";
import { shapeBooking, shapeResponse } from "../shape.js";
import { calendarDate, fail, isoDate, listNote, ok, pagedNote, pagingShape } from "./shared.js";

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

export function registerBookingTools(
  server: McpServer,
  client: KennelBookerClient,
  config: Config
): void {
  const shape = (payload: unknown) =>
    shapeResponse(payload, shapeBooking, config.rawResponses);

  server.registerTool(
    "list_bookings",
    {
      title: "List bookings",
      description:
        "Search this kennel's bookings. Every filter is optional and they " +
        "combine, so `status=new` with `from`/`to` returns unconfirmed " +
        "bookings in that window.\n\n" +
        "Use this for questions about a period or a category of booking. For " +
        "a single known booking prefer get_booking, and for a specific day's " +
        "arrivals or departures prefer list_arrivals or list_departures, " +
        "which match on the check-in or check-out date exactly.\n\n" +
        "Returns a paged envelope: page, pageSize, totalRecords, totalPages, " +
        "items. Each booking carries the customer's name and contact details, " +
        "the pet names, dates and times, room, payment state, createdDate, " +
        "updatedDate and, on cancelled bookings, a cancellationReason and " +
        "cancellationDate.\n\n" +
        "`from`/`to` match the check-in date and `checkOutFrom`/`checkOutTo` " +
        "match the check-out date. A stay that starts before your window and " +
        "ends inside it will only be found by the check-out pair, so for " +
        "\"every booking touching May\" ask twice and merge, rather than " +
        "assuming one range covers it.",
      inputSchema: {
        from: isoDate
          .optional()
          .describe("Only bookings checking in on or after this date."),
        to: isoDate
          .optional()
          .describe("Only bookings checking in on or before this date."),
        checkOutFrom: isoDate
          .optional()
          .describe("Only bookings checking out on or after this date."),
        checkOutTo: isoDate
          .optional()
          .describe("Only bookings checking out on or before this date."),
        updatedSince: isoDate
          .optional()
          .describe(
            "Only bookings changed on or after this date. Use it to sync " +
              "incrementally rather than re-reading everything."
          ),
        bookingType: z
          .string()
          .optional()
          .describe(
            "Booking type, for example boarding, daycare, grooming or training. " +
              "The set of types is configured per business."
          ),
        status: z
          .string()
          .optional()
          .describe(
            "Booking status, for example new or confirmed. Statuses are " +
              "configured per business, so read one back from a booking " +
              "before filtering on a value you have not seen."
          ),
        customerId: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Only bookings belonging to this customer."),
        serviceId: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Only bookings for this service."),
        search: z
          .string()
          .optional()
          .describe("Free-text search over bookings, for example a reference like KB000229."),
        ...pagingShape,
      },
      annotations: { ...READ_ONLY, title: "List bookings" },
    },
    async (args) => {
      try {
        const payload = await client.get("/bookings", {
          "request.from": args.from,
          "request.to": args.to,
          "request.checkOutFrom": args.checkOutFrom,
          "request.checkOutTo": args.checkOutTo,
          "request.updatedSince": args.updatedSince,
          "request.bookingType": args.bookingType,
          "request.status": args.status,
          "request.customerId": args.customerId,
          "request.serviceId": args.serviceId,
          "request.search": args.search,
          "request.page": args.page,
          "request.pageSize": args.pageSize,
        });

        return ok(shape(payload), pagedNote(payload, "bookings"));
      } catch (error) {
        return fail(error);
      }
    }
  );

  server.registerTool(
    "get_booking",
    {
      title: "Get a booking",
      description:
        "Fetch one booking by its numeric id or by its booking reference. " +
        "Supply exactly one of them.\n\n" +
        "References look like 1-WTKB000229 and are what a customer quotes; " +
        "ids are internal. If you only have a partial reference or a name, " +
        "search with list_bookings first.",
      inputSchema: {
        bookingId: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("The numeric booking id."),
        reference: z
          .string()
          .min(1)
          .optional()
          .describe("The booking reference, for example 1-WTKB000229."),
      },
      annotations: { ...READ_ONLY, title: "Get a booking" },
    },
    async (args) => {
      const hasId = args.bookingId !== undefined;
      const hasReference = args.reference !== undefined && args.reference.trim() !== "";

      if (hasId === hasReference) {
        return fail(
          new Error(
            "Supply exactly one of bookingId or reference. " +
              (hasId
                ? "Both were given."
                : "Neither was given - use list_bookings to find the booking first.")
          )
        );
      }

      try {
        const path = hasId
          ? `/bookings/${args.bookingId}`
          : `/bookings/reference/${encodeURIComponent(args.reference!.trim())}`;

        const payload = await client.get(path);

        return ok(shape(payload));
      } catch (error) {
        return fail(error);
      }
    }
  );

  server.registerTool(
    "list_arrivals",
    {
      title: "List arrivals for a date",
      description:
        "Every booking checking in on one calendar date - the day's arrivals " +
        "list. Returns a plain array, not a paged envelope, so it is the right " +
        "tool for 'who is arriving today' and for building a day sheet.",
      inputSchema: {
        date: calendarDate.describe("The check-in date, as YYYY-MM-DD."),
      },
      annotations: { ...READ_ONLY, title: "List arrivals for a date" },
    },
    async (args) => {
      try {
        const payload = await client.get("/bookings/checkin", { date: args.date });

        return ok(shape(payload), listNote(payload, "bookings", `checking in on ${args.date}`));
      } catch (error) {
        return fail(error);
      }
    }
  );

  server.registerTool(
    "list_departures",
    {
      title: "List departures for a date",
      description:
        "Every booking checking out on one calendar date - the day's " +
        "departures list. Returns a plain array, not a paged envelope. Pair " +
        "with list_arrivals to build a full day sheet.",
      inputSchema: {
        date: calendarDate.describe("The check-out date, as YYYY-MM-DD."),
      },
      annotations: { ...READ_ONLY, title: "List departures for a date" },
    },
    async (args) => {
      try {
        const payload = await client.get("/bookings/checkout", { date: args.date });

        return ok(shape(payload), listNote(payload, "bookings", `checking out on ${args.date}`));
      } catch (error) {
        return fail(error);
      }
    }
  );
}
