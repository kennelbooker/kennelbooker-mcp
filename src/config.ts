/**
 * Configuration is read once, from the environment, at start-up.
 *
 * MCP clients launch this server as a subprocess and pass settings through
 * `env` in their config file, so there is no command line to parse and no
 * config file of our own to find.
 */

const DEFAULT_BASE_URL = "https://api.kennelbooker.com/api/v1";
const DEFAULT_TIMEOUT_MS = 30_000;

export interface Config {
  /** The business API key sent as the X-Api-Key header. */
  apiKey: string;
  /** Base URL including the /api/v1 version segment, no trailing slash. */
  baseUrl: string;
  /** Per-request timeout in milliseconds. */
  timeoutMs: number;
  /** When true, hand back the API's JSON untouched instead of tidying it. */
  rawResponses: boolean;
  /** When true, write request diagnostics to stderr. */
  debug: boolean;
}

export class ConfigError extends Error {}

function readFlag(env: NodeJS.ProcessEnv, name: string): boolean {
  const value = env[name];

  if (!value) return false;

  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const apiKey = env.KB_API_KEY?.trim();

  if (!apiKey) {
    throw new ConfigError(
      "KB_API_KEY is not set. Generate a key in KennelBooker under " +
        "Settings > API, then add it to the env block of your MCP client " +
        "config. See the README for an example."
    );
  }

  // An .mcpb bundle substitutes user_config values into the environment. When
  // an optional field is left blank some hosts pass the literal placeholder
  // through, so treat anything still containing `${` as not supplied.
  const configuredUrl = env.KB_API_BASE_URL?.trim();
  const baseUrl = (
    configuredUrl && !configuredUrl.includes("${") ? configuredUrl : DEFAULT_BASE_URL
  ).replace(/\/+$/, "");

  if (!/^https?:\/\//i.test(baseUrl)) {
    throw new ConfigError(
      `KB_API_BASE_URL must be an absolute http(s) URL. Got: ${baseUrl}`
    );
  }

  // The key travels in a header on every call, so refuse to send it anywhere
  // that is not TLS-protected. localhost is allowed so the server can be
  // pointed at a development instance of the API.
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)([:/]|$)/i.test(baseUrl);

  if (!/^https:/i.test(baseUrl) && !isLocal) {
    throw new ConfigError(
      "KB_API_BASE_URL must use https so the API key is not sent in clear " +
        `text. Got: ${baseUrl}`
    );
  }

  const timeoutRaw = env.KB_TIMEOUT_MS?.trim();
  let timeoutMs = DEFAULT_TIMEOUT_MS;

  if (timeoutRaw) {
    const parsed = Number(timeoutRaw);

    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new ConfigError(
        `KB_TIMEOUT_MS must be a positive number of milliseconds. Got: ${timeoutRaw}`
      );
    }

    timeoutMs = parsed;
  }

  return {
    apiKey,
    baseUrl,
    timeoutMs,
    rawResponses: readFlag(env, "KB_RAW_RESPONSES"),
    debug: readFlag(env, "KB_DEBUG"),
  };
}
