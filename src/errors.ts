/**
 * Turns an API failure into a sentence a model can act on.
 *
 * The wording mirrors the error catalogue published on the developer portal
 * (ApiErrorCatalog.cs) so the advice a model gives matches the advice a human
 * reads in the docs.
 */

interface ErrorGuidance {
  code: string;
  meaning: string;
  nextStep: string;
}

const CATALOG: Record<number, ErrorGuidance> = {
  400: {
    code: "invalid_request",
    meaning: "The request is malformed or contains invalid values.",
    nextStep: "Correct the arguments using the validation detail below and try again.",
  },
  401: {
    code: "authentication_failed",
    meaning: "The API key is missing, invalid or no longer active.",
    nextStep:
      "Check KB_API_KEY in the MCP client config. A new key can be generated " +
      "in KennelBooker under Settings > API. Do not retry with the same key.",
  },
  403: {
    code: "forbidden",
    meaning: "This API key cannot perform this action.",
    nextStep: "Check the key belongs to the right business. Do not retry.",
  },
  404: {
    code: "not_found",
    meaning: "The record does not exist, or belongs to a different business.",
    nextStep:
      "Check the identifier. Searching by name or reference is often more " +
      "reliable than guessing an id.",
  },
  409: {
    code: "conflict",
    meaning: "The request conflicts with the current state of the record.",
    nextStep: "Re-read the record and try again if it still makes sense.",
  },
  429: {
    code: "rate_limit_exceeded",
    meaning: "Too many requests have been sent.",
    nextStep:
      "Wait before retrying, honouring the Retry-After value when one is given. " +
      "Prefer one large page over many small ones.",
  },
  500: {
    code: "internal_error",
    meaning: "KennelBooker could not complete an otherwise valid request.",
    nextStep:
      "Retry once after a short pause. If it persists, quote the request id " +
      "below to KennelBooker support.",
  },
  503: {
    code: "service_unavailable",
    meaning: "The API is temporarily unavailable.",
    nextStep: "Retry after a pause, backing off between attempts.",
  },
};

export class KennelBookerApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** X-Request-Id from the response. Support use this to trace a call. */
  readonly requestId: string | null;
  readonly detail: string | null;

  constructor(
    status: number,
    requestId: string | null,
    detail: string | null,
    path: string
  ) {
    const guidance = CATALOG[status];

    const parts: string[] = [];

    if (guidance) {
      parts.push(`${status} ${guidance.code}: ${guidance.meaning}`);
    } else {
      parts.push(`${status}: The KennelBooker API rejected the request to ${path}.`);
    }

    if (detail) parts.push(`API said: ${detail}`);
    if (guidance) parts.push(guidance.nextStep);
    if (requestId) parts.push(`Request id: ${requestId}`);

    super(parts.join(" "));

    this.name = "KennelBookerApiError";
    this.status = status;
    this.code = guidance?.code ?? "http_error";
    this.requestId = requestId;
    this.detail = detail;
  }
}

export class KennelBookerTransportError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = "KennelBookerTransportError";
  }
}
