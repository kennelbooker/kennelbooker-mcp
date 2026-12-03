#!/usr/bin/env node
/**
 * KennelBooker MCP server.
 *
 * Exposes the read-only KennelBooker public API to MCP clients over stdio.
 * The client launches this file as a subprocess and speaks JSON-RPC on
 * stdin/stdout, so nothing else may ever be written to stdout.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { KennelBookerClient } from "./client.js";
import { ConfigError, loadConfig } from "./config.js";
import { registerAllTools } from "./tools/index.js";

const SERVER_NAME = "kennelbooker";
const SERVER_VERSION = "0.1.0";

const INSTRUCTIONS = `Read-only access to one KennelBooker business: its bookings, customers and pets.

The API key in this server's configuration ties every call to a single
business, so there is never a need to pass a business or kennel id.

Finding things:
- Bookings by period, type or status: list_bookings.
- One booking you can name: get_booking, by id or by reference.
- A day's arrivals or departures: list_arrivals / list_departures.
- People: list_customers (search covers name, email and mobile), then
  get_customer, list_customer_pets or list_customer_bookings.
- Animals: list_pets (search covers pet and owner name), then get_pet.
- Extras scheduled on bookings (nail trims, baths and the like), with who is
  assigned: list_additional_services, for a window of up to 31 days. Fetch the
  window once; use updatedSince for follow-ups.

Dates are ISO. Pass YYYY-MM-DD for a day, or a full ISO date-time for a
boundary. Times come back in UTC.

Lists are paged and report totalRecords and totalPages; ask for the next page
rather than assuming the first page is everything.

This server cannot create, change or cancel anything - the API is read-only.
If asked to make a booking, say so and describe what the customer or staff
member would do in KennelBooker instead.

The records here include real customer names, addresses, phone numbers, email
addresses and veterinary detail. Use them to answer the question at hand and
do not repeat more personal detail than the answer needs.`;

async function main(): Promise<void> {
  const config = loadConfig();
  const client = new KennelBookerClient(config);

  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: INSTRUCTIONS }
  );

  registerAllTools(server, client, config);

  const transport = new StdioServerTransport();

  await server.connect(transport);

  if (config.debug) {
    process.stderr.write(
      `[kennelbooker-mcp] ready, talking to ${config.baseUrl}\n`
    );
  }
}

main().catch((error: unknown) => {
  // A start-up failure must be legible in the client's MCP log, which reads
  // stderr. Configuration mistakes are the common case, so say plainly what
  // is wrong rather than printing a stack trace.
  if (error instanceof ConfigError) {
    process.stderr.write(`[kennelbooker-mcp] ${error.message}\n`);
    process.exit(1);
  }

  process.stderr.write(
    `[kennelbooker-mcp] failed to start: ${
      error instanceof Error ? (error.stack ?? error.message) : String(error)
    }\n`
  );
  process.exit(1);
});
