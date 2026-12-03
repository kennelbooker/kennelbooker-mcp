import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { KennelBookerClient } from "../client.js";
import type { Config } from "../config.js";
import { registerAdditionalServiceTools } from "./additionalServices.js";
import { registerBookingTools } from "./bookings.js";
import { registerCustomerTools } from "./customers.js";
import { registerPetTools } from "./pets.js";
import { registerSystemTools } from "./system.js";

export function registerAllTools(
  server: McpServer,
  client: KennelBookerClient,
  config: Config
): void {
  registerBookingTools(server, client, config);
  registerCustomerTools(server, client, config);
  registerPetTools(server, client, config);
  registerAdditionalServiceTools(server, client, config);
  registerSystemTools(server, client, config);
}
