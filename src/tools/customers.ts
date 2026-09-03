import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { KennelBookerClient } from "../client.js";
import type { Config } from "../config.js";
import { shapeBooking, shapeCustomer, shapePet, shapeResponse } from "../shape.js";
import { fail, isoDate, listNote, ok, pagedNote, pagingShape } from "./shared.js";

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

export function registerCustomerTools(
  server: McpServer,
  client: KennelBookerClient,
  config: Config
): void {
  server.registerTool(
    "list_customers",
    {
      title: "List customers",
      description:
        "Search this kennel's customers. `search` covers first name, surname, " +
        "email and mobile, so it is the usual way to find someone by name.\n\n" +
        "Archived customers are excluded unless you pass archived=true.\n\n" +
        "Returns a paged envelope: page, pageSize, totalRecords, totalPages, " +
        "items. Each customer carries contact details, address, emergency " +
        "contact and a `consent` object listing the marketing and messaging " +
        "permissions they have granted. Permissions not listed are not granted.",
      inputSchema: {
        search: z
          .string()
          .optional()
          .describe("Free text matched against first name, surname, email and mobile."),
        createdSince: isoDate
          .optional()
          .describe("Only customers created on or after this date."),
        updatedSince: isoDate
          .optional()
          .describe("Only customers updated on or after this date."),
        archived: z
          .boolean()
          .optional()
          .describe("Include archived customers. Omit to see active customers only."),
        ...pagingShape,
      },
      annotations: { ...READ_ONLY, title: "List customers" },
    },
    async (args) => {
      try {
        const payload = await client.get("/customers", {
          "request.search": args.search,
          "request.createdSince": args.createdSince,
          "request.updatedSince": args.updatedSince,
          "request.archived": args.archived,
          "request.page": args.page,
          "request.pageSize": args.pageSize,
        });

        return ok(
          shapeResponse(payload, shapeCustomer, config.rawResponses),
          pagedNote(payload, "customers")
        );
      } catch (error) {
        return fail(error);
      }
    }
  );

  server.registerTool(
    "get_customer",
    {
      title: "Get a customer",
      description:
        "Fetch one customer by id, including their contact details, address, " +
        "emergency contact and messaging consent.\n\n" +
        "If you have a name rather than an id, use list_customers first.",
      inputSchema: {
        customerId: z.number().int().positive().describe("The numeric customer id."),
      },
      annotations: { ...READ_ONLY, title: "Get a customer" },
    },
    async (args) => {
      try {
        const payload = await client.get(`/customers/${args.customerId}`);

        return ok(shapeResponse(payload, shapeCustomer, config.rawResponses));
      } catch (error) {
        return fail(error);
      }
    }
  );

  server.registerTool(
    "list_customer_pets",
    {
      title: "List a customer's pets",
      description:
        "Every pet belonging to one customer, with breed, dates, feeding and " +
        "medication detail. Returns a plain array, not a paged envelope.\n\n" +
        "Use this when you already know the customer. To search pets across " +
        "the whole business use list_pets.",
      inputSchema: {
        customerId: z.number().int().positive().describe("The numeric customer id."),
      },
      annotations: { ...READ_ONLY, title: "List a customer's pets" },
    },
    async (args) => {
      try {
        const payload = await client.get(`/customers/${args.customerId}/pets`);

        return ok(
          shapeResponse(payload, shapePet, config.rawResponses),
          listNote(payload, "pets", `for customer ${args.customerId}`)
        );
      } catch (error) {
        return fail(error);
      }
    }
  );

  server.registerTool(
    "list_customer_bookings",
    {
      title: "List a customer's bookings",
      description:
        "One customer's booking history, with the same filters and paged " +
        "envelope as list_bookings. Use it for questions like how often " +
        "someone books, or when they last stayed.",
      inputSchema: {
        customerId: z.number().int().positive().describe("The numeric customer id."),
        from: isoDate.optional().describe("Start of the booking date range, inclusive."),
        to: isoDate.optional().describe("End of the booking date range, inclusive."),
        bookingType: z
          .string()
          .optional()
          .describe("Booking type, for example boarding or daycare."),
        status: z.string().optional().describe("Booking status, for example new or confirmed."),
        serviceId: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Only bookings for this service."),
        search: z.string().optional().describe("Free-text search over this customer's bookings."),
        ...pagingShape,
      },
      annotations: { ...READ_ONLY, title: "List a customer's bookings" },
    },
    async (args) => {
      try {
        const payload = await client.get(`/customers/${args.customerId}/bookings`, {
          "request.from": args.from,
          "request.to": args.to,
          "request.bookingType": args.bookingType,
          "request.status": args.status,
          "request.serviceId": args.serviceId,
          "request.search": args.search,
          "request.page": args.page,
          "request.pageSize": args.pageSize,
        });

        return ok(
          shapeResponse(payload, shapeBooking, config.rawResponses),
          pagedNote(payload, "bookings")
        );
      } catch (error) {
        return fail(error);
      }
    }
  );
}
