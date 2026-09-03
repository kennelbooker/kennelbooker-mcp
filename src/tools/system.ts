import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { KennelBookerClient } from "../client.js";
import type { Config } from "../config.js";
import { ok } from "./shared.js";

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

export function registerSystemTools(
  server: McpServer,
  client: KennelBookerClient,
  config: Config
): void {
  server.registerTool(
    "check_api_status",
    {
      title: "Check API status",
      description:
        "Diagnostic. Checks that the KennelBooker API is reachable, reports " +
        "its version, and confirms the configured API key is accepted.\n\n" +
        "Run this when another tool fails, to tell three things apart: the " +
        "API being down, the base URL being wrong, and the API key being " +
        "missing or revoked. It reads no customer data.",
      inputSchema: {},
      annotations: { ...READ_ONLY, title: "Check API status" },
    },
    async () => {
      const report: Record<string, unknown> = { baseUrl: config.baseUrl };

      // /health and /version are anonymous, so they answer even when the key
      // is bad. That is what separates "API is down" from "key is wrong".
      try {
        report.health = await client.get("/health");
      } catch (error) {
        report.health = "unreachable";
        report.healthError = error instanceof Error ? error.message : String(error);

        return ok(report, "The KennelBooker API could not be reached.");
      }

      try {
        report.version = await client.get("/version");
      } catch {
        report.version = "unavailable";
      }

      // One cheap authenticated call to prove the key works.
      try {
        await client.get("/customers", { "request.page": 1, "request.pageSize": 1 });

        report.apiKey = "accepted";

        return ok(report, "The API is reachable and the API key is working.");
      } catch (error) {
        report.apiKey = "rejected";
        report.apiKeyError = error instanceof Error ? error.message : String(error);

        return ok(
          report,
          "The API is reachable but the API key was rejected. Check KB_API_KEY " +
            "in the MCP client config against the key shown in KennelBooker " +
            "under Settings > API."
        );
      }
    }
  );
}
