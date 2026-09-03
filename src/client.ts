import { randomUUID } from "node:crypto";
import type { Config } from "./config.js";
import { KennelBookerApiError, KennelBookerTransportError } from "./errors.js";

/**
 * Query values as the tools express them. `undefined` means "not supplied"
 * and is dropped; the API applies its own default.
 */
export type QueryValue = string | number | boolean | undefined;

const REQUEST_ID_HEADER = "X-Request-Id";

export class KennelBookerClient {
  constructor(private readonly config: Config) {}

  /**
   * GET a path relative to the configured base URL, e.g. "/bookings/229".
   *
   * The API is read-only, so GET is the only verb the client offers. If write
   * endpoints are added later this is the place to grow a `post` sibling.
   */
  async get<T = unknown>(path: string, query: Record<string, QueryValue> = {}): Promise<T> {
    const url = this.buildUrl(path, query);

    // The API generates a request id when we do not supply one, but sending
    // our own means the same id appears in our stderr log and in KennelBooker's
    // server log, which is what support needs to trace a call.
    const requestId = randomUUID().replace(/-/g, "");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);

    let response: Response;

    try {
      response = await fetch(url, {
        method: "GET",
        headers: {
          "X-Api-Key": this.config.apiKey,
          Accept: "application/json",
          [REQUEST_ID_HEADER]: requestId,
          "User-Agent": "kennelbooker-mcp",
        },
        signal: controller.signal,
      });
    } catch (cause) {
      if (controller.signal.aborted) {
        throw new KennelBookerTransportError(
          `The request to ${path} timed out after ${this.config.timeoutMs}ms. ` +
            "Try a smaller pageSize, or raise KB_TIMEOUT_MS.",
          cause
        );
      }

      throw new KennelBookerTransportError(
        `Could not reach the KennelBooker API at ${this.config.baseUrl}. ` +
          "Check the machine is online and KB_API_BASE_URL is correct. " +
          `(${(cause as Error)?.message ?? String(cause)})`,
        cause
      );
    } finally {
      clearTimeout(timer);
    }

    const responseId = response.headers.get(REQUEST_ID_HEADER) ?? requestId;
    const body = await response.text();

    this.log(`${response.status} GET ${url} (request id ${responseId})`);

    if (!response.ok) {
      throw new KennelBookerApiError(
        response.status,
        responseId,
        extractErrorDetail(body),
        path
      );
    }

    if (!body.trim()) return undefined as T;

    try {
      return JSON.parse(body) as T;
    } catch {
      throw new KennelBookerTransportError(
        `The API returned a response that is not JSON for ${path}. ` +
          `First 200 characters: ${body.slice(0, 200)}`
      );
    }
  }

  private buildUrl(path: string, query: Record<string, QueryValue>): string {
    const url = new URL(this.config.baseUrl + path);

    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === "") continue;

      url.searchParams.set(key, String(value));
    }

    return url.toString();
  }

  private log(message: string): void {
    // stdout carries the MCP protocol. Diagnostics must go to stderr only.
    if (this.config.debug) process.stderr.write(`[kennelbooker-mcp] ${message}\n`);
  }
}

/**
 * The API reports failures in two shapes: `{ "Message": "..." }` from Web API's
 * own error responses, and `{ "error": { code, message, requestId } }` from the
 * global exception filter. Read whichever is present.
 */
function extractErrorDetail(body: string): string | null {
  if (!body.trim()) return null;

  try {
    const parsed = JSON.parse(body) as {
      Message?: string;
      message?: string;
      MessageDetail?: string;
      error?: { message?: string };
    };

    const detail =
      parsed.error?.message ?? parsed.Message ?? parsed.message ?? parsed.MessageDetail;

    return detail ? String(detail) : null;
  } catch {
    return body.slice(0, 300);
  }
}
