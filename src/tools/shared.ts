import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

/**
 * Every list endpoint takes the same two paging parameters, spelled
 * `request.page` and `request.pageSize` on the wire.
 *
 * The API clamps page size to 500 on the customers endpoint only, so we clamp
 * here as well to keep the three list tools behaving the same way.
 */
export const pagingShape = {
  page: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe("One-based page number. Defaults to 1."),
  pageSize: z
    .number()
    .int()
    .min(1)
    .max(500)
    .optional()
    .describe(
      "Records per page, 1-500. Prefer one large page over many small ones."
    ),
};

/** ISO date (2026-05-07) or full date-time (2026-05-07T00:00:00Z). */
export const isoDate = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/,
    "Use YYYY-MM-DD, or a full ISO date-time such as 2026-05-07T09:00:00Z."
  );

/** Calendar date only. The checkin/checkout endpoints ignore any time part. */
export const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD, for example 2026-05-07.");

/**
 * Wrap a payload as a tool result. `note` is a single orienting sentence -
 * how many records came back, whether more pages exist - so the model does not
 * have to infer it from the envelope.
 */
export function ok(payload: unknown, note?: string): CallToolResult {
  const json = JSON.stringify(payload ?? null, null, 2);

  return {
    content: [{ type: "text", text: note ? `${note}\n\n${json}` : json }],
  };
}

export function fail(error: unknown): CallToolResult {
  const message = error instanceof Error ? error.message : String(error);

  return {
    content: [{ type: "text", text: message }],
    isError: true,
  };
}

/** Describe a paged envelope in one line. */
export function pagedNote(payload: unknown, noun: string): string | undefined {
  if (typeof payload !== "object" || payload === null) return undefined;

  const envelope = payload as {
    page?: number;
    totalPages?: number;
    totalRecords?: number;
    items?: unknown[];
  };

  if (!Array.isArray(envelope.items)) return undefined;

  const shown = envelope.items.length;
  const total = envelope.totalRecords;
  const page = envelope.page ?? 1;
  const pages = envelope.totalPages ?? 1;

  if (shown === 0) return `No ${noun} matched those filters.`;

  const more =
    pages > page
      ? ` Ask for page ${page + 1} to see more.`
      : "";

  return `${shown} ${noun} on page ${page} of ${pages}` +
    (typeof total === "number" ? `, ${total} in total.` : ".") +
    more;
}

/** Describe a bare array response in one line. */
export function listNote(payload: unknown, noun: string, context: string): string {
  const count = Array.isArray(payload) ? payload.length : 0;

  return count === 0
    ? `No ${noun} ${context}.`
    : `${count} ${noun} ${context}.`;
}
