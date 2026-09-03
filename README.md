# KennelBooker MCP server

A [Model Context Protocol](https://modelcontextprotocol.io) server that gives an AI
assistant read-only access to one KennelBooker business — its bookings, customers and
pets — through the existing public API at `api.kennelbooker.com`.

It sits alongside `KennelBooker.Api` and `KennelBooker.Developer`, and adds nothing to
either. It is a client: it calls the same v1 endpoints, with the same `X-Api-Key`, that
the developer portal documents. Anything the API cannot do, this cannot do.

Once installed, a kennel owner can ask their assistant *"who's arriving tomorrow?"*,
*"does Poppy have any medication?"* or *"how many boarding bookings are unpaid this
month?"* and get an answer from live data.

## What it exposes

Eleven tools, all read-only.

| Tool | API call | Use |
|---|---|---|
| `list_bookings` | `GET /bookings` | Bookings by date range, type, status, customer, service or free text. Paged. |
| `get_booking` | `GET /bookings/{id}` or `/bookings/reference/{ref}` | One booking, by id or by the reference a customer quotes. |
| `list_arrivals` | `GET /bookings/checkin?date=` | A day's arrivals. |
| `list_departures` | `GET /bookings/checkout?date=` | A day's departures. |
| `list_customers` | `GET /customers` | Customers by name, email, mobile, created/updated date, archived state. Paged. |
| `get_customer` | `GET /customers/{id}` | One customer, with contact details and messaging consent. |
| `list_customer_pets` | `GET /customers/{id}/pets` | That customer's pets. |
| `list_customer_bookings` | `GET /customers/{id}/bookings` | That customer's booking history. Paged. |
| `list_pets` | `GET /pets` | Pets by name, owner name, species or breed. Paged. |
| `get_pet` | `GET /pets/{id}` | One pet's full care record. |
| `check_api_status` | `GET /health`, `/version`, `/customers?pageSize=1` | Diagnostic: is the API up, and is the key accepted? |

The two `get_booking` endpoints are deliberately one tool — an assistant holding a
reference and an assistant holding an id are answering the same question.

## Install

Everyone needs an API key first: generate one in KennelBooker under **Settings → API**
(`settings_api.aspx`).

### Claude Desktop — the `.mcpb` bundle

The route for kennel owners. No Node install, no config file to edit.

Download `kennelbooker-mcp-<version>.mcpb` from the
[latest release](https://github.com/kennelbooker/kennelbooker-mcp/releases/latest), open
Claude Desktop's **Settings → Extensions**, and drag the file onto that page. It asks for
the API key during install and stores it securely.

### Developers — npm

```json
{
  "mcpServers": {
    "kennelbooker": {
      "command": "npx",
      "args": ["-y", "@kennelbooker/mcp"],
      "env": { "KB_API_KEY": "kb_live_your_api_key" }
    }
  }
}
```

That goes in `%APPDATA%\Claude\claude_desktop_config.json` on Windows or
`~/Library/Application Support/Claude/claude_desktop_config.json` on macOS. For Claude
Code:

```bash
claude mcp add kennelbooker --env KB_API_KEY=kb_live_your_api_key -- npx -y @kennelbooker/mcp
```

Any MCP client that speaks stdio works the same way. Requires Node 18 or later.

### From source

```bash
npm install
npm run build
```

Then point your client at `node /path/to/dist/index.js` with `KB_API_KEY` in the
environment.

## Building and releasing

```bash
npm run build     # compile TypeScript to dist/
npm test          # build, then run the end-to-end smoke test
npm run bundle    # build the .mcpb for Claude Desktop, into build/
```

`npm run bundle` stages the compiled server with production-only dependencies, writes the
bundle's own `package.json` (it needs `"type": "module"` or the ESM entry point will not
load), and packs it with the `mcpb` CLI. It refuses to build if `package.json` and
`manifest.json` disagree about the version.

Releases are automated. Bump the version in **both** `package.json` and `manifest.json`,
tag, and push:

```bash
git tag v0.2.0 && git push --follow-tags
```

`.github/workflows/release.yml` then checks the tag matches both files, runs the tests,
publishes to npm with provenance, builds the `.mcpb`, and attaches it to a GitHub release.
It needs one repository secret, `NPM_TOKEN`, with publish rights on the `@kennelbooker`
scope.

## Configuration

Every setting is an environment variable, because that is all an MCP client passes to a
stdio server. Only the first is required.

| Variable | Default | Purpose |
|---|---|---|
| `KB_API_KEY` | — | The business API key. Sent as `X-Api-Key`. |
| `KB_API_BASE_URL` | `https://api.kennelbooker.com/api/v1` | Point at a staging or local API. Must be `https` unless it is localhost. |
| `KB_TIMEOUT_MS` | `30000` | Per-request timeout. |
| `KB_RAW_RESPONSES` | off | Set to `1` to return the API's JSON untouched, bypassing the tidying below. |
| `KB_DEBUG` | off | Set to `1` to log each request to stderr, with its request id. |

`.env.example` has the same list in copy-and-paste form. The server does not read a
`.env` file itself — the key belongs in the MCP client's config, so there is exactly one
place to look for it.

## Response tidying

The API's own JSON is already camel-cased with nulls dropped, but the pet and customer
records are wide and sparse: fifteen medication columns, four dietary columns, fifteen
consent booleans, five address lines. Sent verbatim to a model, most of a pet record is
empty strings.

So before returning a record the server:

- **drops** nulls, empty strings and empty objects — but keeps `false` and `0`, because
  "not paid" and "no pets" are answers;
- **folds** `medication`, `medication2`…`medication5` and their `Noon`/`Pm` siblings into
  a `medication` list of the slots actually in use;
- **folds** the four dietary columns into one `diet` object;
- **folds** the fifteen consent booleans into `consent: { email: [...], sms: [...],
  push: [...] }`, listing only what has been granted — anything absent is not consented to;
- **folds** the five address lines and postcode into one `address` array, de-duplicated;
- **drops** duplicate columns where both spellings hold the same value (`petType` beside
  `species`, `gender` beside `sex`, `microchipNumber` beside `microchip`) and internal
  columns that mean nothing outside the database (`kennelId`, `tempPetId`);
- **renames** `roomAllocation` to `roomName`, which is what the developer portal documents.

A typical pet record drops from about 45 fields to a dozen. Nothing is invented, and
`KB_RAW_RESPONSES=1` turns all of it off.

## Errors

HTTP failures are translated into the wording of the developer portal's error catalogue,
plus the `X-Request-Id` of the failed call so support can trace it:

```
401 authentication_failed: The API key is missing, invalid or no longer active.
API said: An API key is required. Check KB_API_KEY in the MCP client config.
A new key can be generated in KennelBooker under Settings > API. Do not retry
with the same key. Request id: 8f3c1e0a...
```

The server sends its own `X-Request-Id` on every call, so the same id appears in the
client's log and in KennelBooker's server log.

When something is wrong, `check_api_status` separates the three causes that look alike
from the outside: the API being down, the base URL being wrong, and the key being
rejected.

## Testing

```bash
npm test
```

`test/smoke.mjs` stands up a stub of the KennelBooker API on localhost, launches the
built server against it over stdio, and drives it with a real MCP client. It checks the
handshake, the tool list, the `request.*` query spelling, the response shaping and the
error mapping. No network access and no API key needed.

To poke at it by hand against the live API:

```bash
npm run inspect
```

## Design notes

**Read-only, and it says so.** Every tool carries `readOnlyHint`, and the server's
instructions tell the model to explain what a human would do in KennelBooker rather than
attempt a write. The API has no write endpoints; if it grows them, they should be added
here deliberately rather than by reflex — a booking created by mistake is a real dog
with nowhere to sleep.

**One business per server.** The API key determines the business, so no tool takes a
kennel or business id and no tool can reach another business's data. A multi-tenant
deployment would need a different transport and a different auth model.

**Personal data.** These records contain real names, addresses, phone numbers, email
addresses and veterinary detail, and they are handed to a model hosted elsewhere. The
server's instructions ask the model not to repeat more personal detail than the answer
needs, but that is guidance, not a control. If a business needs a harder boundary, the
place to add it is `src/shape.ts`, where a redaction pass could mask contact details
before they leave the machine.

## Layout

```
manifest.json       the .mcpb bundle manifest (version must match package.json)
icon.png            bundle icon, from the KennelBooker favicon set
scripts/
  build-bundle.mjs  stages and packs the .mcpb
portal/
  Mcp.aspx          the developer portal's install page (+ code-behind, designer)
  Sidebar.ascx      patched portal sidebar, adding the nav links
.github/workflows/
  ci.yml            build, test, and test the packed bundle
  release.yml       on a v* tag: publish to npm and attach the .mcpb to a release
src/
  index.ts          stdio wiring, server instructions, start-up errors
  config.ts         environment variables, validated once at start-up
  client.ts         HTTP, auth header, timeouts, request ids
  errors.ts         HTTP status -> the developer portal's error catalogue
  shape.ts          response tidying (see above)
  tools/
    bookings.ts     list_bookings, get_booking, list_arrivals, list_departures
    customers.ts    list_customers, get_customer, list_customer_pets, list_customer_bookings
    pets.ts         list_pets, get_pet
    system.ts       check_api_status
    shared.ts       paging and date schemas, result helpers
test/
  smoke.mjs         end-to-end test against a stub API
```

## Where the facts came from

Everything here was read out of the solution rather than assumed:

- **Base URL** `https://api.kennelbooker.com/api/v1` — `ApiDocumentationCatalog.GetApiBaseUrl()`.
- **Auth header** `X-Api-Key` — `ApiKeyAuthenticationHandler`, which falls back to that
  name when the `ApiKeyHeaderName` app setting is absent.
- **Anonymous paths** `/health`, `/version`, `/swagger` — `IsAnonymousPath()` in the same
  handler. This is why `check_api_status` can tell a dead API from a bad key.
- **Endpoints and route templates** — the `RoutePrefix`/`Route` attributes on
  `BookingsController`, `CustomersController`, `PetsController` and `HealthController`.
- **Filter parameters** — `BookingSearchRequest`, `CustomerSearchRequest` and
  `PetSearchRequest` in `KMS_Service`, cross-checked against the portal's filter catalogues.
- **camelCase JSON, nulls dropped, UTC dates** — the `JsonSerializerSettings` in
  `WebApiConfig.Register`.
- **Error wording** — `ApiErrorCatalog` on the developer portal.
- **`X-Request-Id`** — `RequestIdHandler`, which honours an inbound id and echoes it back.
