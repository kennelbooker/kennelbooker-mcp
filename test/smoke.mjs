/**
 * End-to-end smoke test.
 *
 * Stands up a stub of the KennelBooker API on localhost, launches the built
 * MCP server against it over stdio, and drives it with a real MCP client.
 * Checks the protocol handshake, the tool list, query-parameter spelling,
 * response shaping and error mapping.
 *
 *   npm run build && node test/smoke.mjs
 *
 * No network access and no API key required.
 */

import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));

// Defaults to the compiled server. Point MCP_ENTRY at an unpacked .mcpb's
// server/index.js to run the same checks against the bundle that ships.
const entry = process.env.MCP_ENTRY
  ? path.resolve(process.env.MCP_ENTRY)
  : path.join(here, "..", "dist", "index.js");

console.log(`Testing ${entry}\n`);

const API_KEY = "kb_test_key";

/** Query strings the stub was asked for, so we can assert on them. */
const seen = [];

const BOOKING = {
  bookingId: 229,
  bookingType: "boarding",
  reference: "1-WTKB000229",
  status: "new",
  customerId: 165,
  customerName: "Example Customer",
  customerPhone: "+353 87 123 4567",
  customerEmail: "customer@example.com",
  petNames: "Poppy",
  numberOfPets: 1,
  serviceId: 1,
  checkInDate: "2026-05-07T00:00:00Z",
  checkOutDate: "2026-05-08T00:00:00Z",
  bookingPaid: false,
  hasPayment: false,
  roomAllocation: "Suite 1",
  checkInTime: "09:15",
  checkOutTime: "17:30",
  checkInTimeSlot: "am",
  checkOutTimeSlot: "pm",
  cancellationReason: "Customer rearranged travel",
  cancellationDate: "2026-04-28T11:02:00Z",
  createdDate: "2026-03-14T09:41:00Z",
  updatedDate: "2026-04-02T16:20:00Z",
};

const PET = {
  petId: 56008,
  kennelId: 1,
  customerId: 165,
  petTypeId: 1,
  petType: "Dog",
  breedId: 4,
  breed: "Labrador",
  name: "Poppy",
  tempPetId: 0,
  sex: "Female",
  gender: "Female",
  species: "dog",
  microchip: "985112345678903",
  microchipNumber: "985112345678903",
  spayed: "Yes",
  weight: "24kg",
  dietaryRequirements: "Own food supplied",
  dietaryRequirementsAm: "One scoop",
  dietaryRequirementsNoon: "",
  dietaryRequirementsPm: "One scoop",
  medication: "Apoquel 16mg",
  medicationNoon: "",
  medicationPm: "Apoquel 16mg",
  medication2: "",
  medication2Noon: "",
  medication2Pm: "",
  medication3: "Ear drops",
  medication3Noon: "",
  medication3Pm: "",
  medication4: "",
  medication5: "",
  notes: "Nervous around other dogs.",
  colour: "Golden",
  crossBreed: false,
  archived: false,
  deleted: false,
  allergies: "Chicken",
  evaluationComplete: 1,
};

const CUSTOMER = {
  customerId: 165,
  firstname: "Example",
  secondname: "Customer",
  email: "customer@example.com",
  emailSecondary: "",
  mobile: "+353 87 123 4567",
  landline: "",
  workPhone: "",
  address: "12 Main Street, Cork",
  address1: "12 Main Street",
  address2: "Cork",
  address3: "",
  address4: "",
  zipCode: "T12 AB34",
  archived: false,
  emergencyContactName: "Next of Kin",
  emergencyContactPhone: "+353 87 765 4321",
  email_Accepts: true,
  email_Accepts_Receipts: true,
  email_Accepts_Marketing: false,
  email_Accepts_Booking_Reminders: true,
  sMS_Accepts: true,
  sMS_Accepts_Marketing: false,
  sMS_Accepts_Booking_Reminders: true,
  sMS_Accepts_Booking_Price_Messages: false,
  pushMessage_Accepts_Booking_Confirmations: false,
  pushMessage_Accepts_Booking_Reminders: false,
  pushMessage_Accepts_Booking_Receipts: false,
  pushMessage_Accepts_Booking_Price_Due: false,
  pushMessage_Accepts_Marketing: false,
  pushMessage_Accepts_Postcards: false,
  pushMessage_Accepts_Direct_Messages: false,
  loyaltyPointsBalance: 120,
};

/** A business with no loyalty scheme returns 0, which must not be tidied away. */
const CUSTOMER_NO_LOYALTY = {
  customerId: 166,
  firstname: "Another",
  secondname: "Customer",
  email: "another@example.com",
  archived: false,
  loyaltyPointsBalance: 0,
};

const paged = (items) => ({
  page: 1,
  pageSize: 25,
  totalRecords: items.length,
  totalPages: 1,
  items,
});

function startStubApi() {
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const route = url.pathname.replace(/^\/api\/v1/, "");
    const anonymous = route === "/health" || route === "/version";

    seen.push({ route, query: url.searchParams.toString() });

    res.setHeader("Content-Type", "application/json");
    res.setHeader("X-Request-Id", "stubrequestid");

    if (!anonymous && req.headers["x-api-key"] !== API_KEY) {
      res.statusCode = 401;
      res.end(JSON.stringify({ Message: "An API key is required." }));
      return;
    }

    const send = (body) => res.end(JSON.stringify(body));

    switch (route) {
      case "/health":
        return send({ status: "ok", utc: "2026-09-02T09:00:00Z" });
      case "/version":
        return send({ version: "1.0.0.0" });
      case "/bookings":
        return send(paged([BOOKING]));
      case "/bookings/checkin":
        return send([BOOKING]);
      case "/bookings/reference/1-WTKB000229":
        return send(BOOKING);
      case "/customers":
        return send(paged([CUSTOMER, CUSTOMER_NO_LOYALTY]));
      case "/customers/165/bookings":
        return send(paged([BOOKING]));
      case "/pets/56008":
        return send(PET);
      case "/pets/999999":
        res.statusCode = 404;
        return send({ Message: "No pet found." });
      default:
        res.statusCode = 404;
        return send({ Message: `Stub has no route for ${route}` });
    }
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

const text = (result) => result.content.map((part) => part.text).join("\n");

/** Tool text is an optional note followed by the JSON payload. */
const json = (result) => {
  const body = text(result);
  const start = [body.indexOf("{"), body.indexOf("[")].filter((i) => i >= 0);

  assert.ok(start.length, `no JSON in tool result: ${body}`);

  return JSON.parse(body.slice(Math.min(...start)));
};

const checks = [];
const check = (name, fn) => checks.push({ name, fn });

let client;

check("lists every tool with a description", async () => {
  const { tools } = await client.listTools();
  const names = tools.map((tool) => tool.name).sort();

  assert.deepEqual(names, [
    "check_api_status",
    "get_booking",
    "get_customer",
    "get_pet",
    "list_arrivals",
    "list_bookings",
    "list_customer_bookings",
    "list_customer_pets",
    "list_customers",
    "list_departures",
    "list_pets",
  ]);

  for (const tool of tools) {
    assert.ok(tool.description?.length > 40, `${tool.name} needs a real description`);
    assert.equal(tool.annotations?.readOnlyHint, true, `${tool.name} must be read-only`);
  }
});

check("check_api_status confirms the key is accepted", async () => {
  const result = await client.callTool({ name: "check_api_status", arguments: {} });

  assert.equal(result.isError, undefined);
  assert.match(text(result), /API key is working/);
  assert.match(text(result), /"version": "1\.0\.0\.0"/);
});

check("list_bookings spells filters as request.*", async () => {
  seen.length = 0;

  const result = await client.callTool({
    name: "list_bookings",
    arguments: { status: "new", from: "2026-05-01", pageSize: 5 },
  });

  const call = seen.find((entry) => entry.route === "/bookings");

  assert.ok(call.query.includes("request.status=new"), call.query);
  assert.ok(call.query.includes("request.from=2026-05-01"), call.query);
  assert.ok(call.query.includes("request.pageSize=5"), call.query);
  assert.match(text(result), /1 bookings on page 1 of 1, 1 in total\./);
});

check("bookings expose roomName, not roomAllocation", async () => {
  const result = await client.callTool({
    name: "get_booking",
    arguments: { reference: "1-WTKB000229" },
  });

  const booking = json(result);

  assert.equal(booking.roomName, "Suite 1");
  assert.equal(booking.roomAllocation, undefined);
  // false must survive: "not paid" is an answer.
  assert.equal(booking.bookingPaid, false);
});

check("get_booking refuses ambiguous arguments", async () => {
  const both = await client.callTool({
    name: "get_booking",
    arguments: { bookingId: 229, reference: "1-WTKB000229" },
  });

  assert.equal(both.isError, true);
  assert.match(text(both), /exactly one/);

  const neither = await client.callTool({ name: "get_booking", arguments: {} });

  assert.equal(neither.isError, true);
});

check("list_arrivals returns a bare array with a count", async () => {
  const result = await client.callTool({
    name: "list_arrivals",
    arguments: { date: "2026-05-07" },
  });

  assert.match(text(result), /1 bookings checking in on 2026-05-07/);

  const call = seen.find((entry) => entry.route === "/bookings/checkin");
  assert.ok(call.query.includes("date=2026-05-07"), call.query);
});

check("list_arrivals rejects a malformed date before calling the API", async () => {
  const before = seen.length;

  const result = await client.callTool({
    name: "list_arrivals",
    arguments: { date: "7th May" },
  });

  assert.equal(result.isError, true);
  assert.equal(seen.length, before, "no request should have been sent");
});

check("pets fold medication slots and drop duplicate columns", async () => {
  const pet = json(await client.callTool({ name: "get_pet", arguments: { petId: 56008 } }));

  assert.deepEqual(pet.medication, [
    { slot: 1, am: "Apoquel 16mg", pm: "Apoquel 16mg" },
    { slot: 3, am: "Ear drops" },
  ]);

  assert.deepEqual(pet.diet, {
    general: "Own food supplied",
    am: "One scoop",
    pm: "One scoop",
  });

  // Duplicated and internal columns are gone.
  assert.equal(pet.petType, undefined);
  assert.equal(pet.gender, undefined);
  assert.equal(pet.microchipNumber, undefined);
  assert.equal(pet.kennelId, undefined);
  assert.equal(pet.tempPetId, undefined);

  // The surviving spellings are intact.
  assert.equal(pet.species, "dog");
  assert.equal(pet.sex, "Female");
  assert.equal(pet.microchip, "985112345678903");
  assert.equal(pet.archived, false);
});

check("customers fold consent flags and address lines", async () => {
  const result = await client.callTool({ name: "list_customers", arguments: {} });
  const customer = json(result).items[0];

  assert.deepEqual(customer.consent, {
    email: ["any", "receipts", "bookingReminders"],
    sms: ["any", "bookingReminders"],
  });

  assert.deepEqual(customer.address, ["12 Main Street, Cork", "12 Main Street", "Cork", "T12 AB34"]);
  assert.equal(customer.emailSecondary, undefined);
  assert.equal(customer.email, "customer@example.com");
});

check("loyalty points survive shaping, including a zero balance", async () => {
  const items = json(await client.callTool({ name: "list_customers", arguments: {} })).items;

  assert.equal(items[0].loyaltyPointsBalance, 120);

  // The tidying pass drops blanks. A zero balance is a real answer - the
  // business runs no loyalty scheme - so it has to survive as 0, not vanish.
  assert.ok("loyaltyPointsBalance" in items[1], "zero balance was dropped from the response");
  assert.equal(items[1].loyaltyPointsBalance, 0);
});

check("booking times and cancellation reason come through", async () => {
  const booking = json(await client.callTool({
    name: "get_booking",
    arguments: { reference: "1-WTKB000229" },
  }));

  assert.equal(booking.checkInTime, "09:15");
  assert.equal(booking.checkOutTime, "17:30");
  assert.equal(booking.checkInTimeSlot, "am");
  assert.equal(booking.checkOutTimeSlot, "pm");
  assert.equal(booking.cancellationReason, "Customer rearranged travel");
  assert.equal(booking.cancellationDate, "2026-04-28T11:02:00Z");
  assert.equal(booking.createdDate, "2026-03-14T09:41:00Z");
  assert.equal(booking.updatedDate, "2026-04-02T16:20:00Z");
});

check("updatedSince is sent as request.updatedSince", async () => {
  seen.length = 0;

  await client.callTool({
    name: "list_bookings",
    arguments: { updatedSince: "2026-09-01T00:00:00Z" },
  });

  const q = seen.find((e) => e.route === "/bookings").query;

  assert.ok(q.includes("request.updatedSince=2026-09-01"), q);
});

check("check-out filters are sent as request.checkOut*", async () => {
  seen.length = 0;

  await client.callTool({
    name: "list_bookings",
    arguments: { from: "2026-05-01", to: "2026-05-31", checkOutFrom: "2026-05-02", checkOutTo: "2026-06-03" },
  });

  const q = seen.find((e) => e.route === "/bookings").query;

  assert.ok(q.includes("request.from=2026-05-01"), q);
  assert.ok(q.includes("request.to=2026-05-31"), q);
  assert.ok(q.includes("request.checkOutFrom=2026-05-02"), q);
  assert.ok(q.includes("request.checkOutTo=2026-06-03"), q);
});

check("a customer's bookings take the same check-out filters", async () => {
  seen.length = 0;

  await client.callTool({
    name: "list_customer_bookings",
    arguments: { customerId: 165, checkOutFrom: "2026-05-02" },
  });

  const call = seen.find((e) => e.route === "/customers/165/bookings");

  assert.ok(call, "no request reached the customer bookings route");
  assert.ok(call.query.includes("request.checkOutFrom=2026-05-02"), call.query);
});

check("a 404 becomes actionable guidance", async () => {
  const result = await client.callTool({ name: "get_pet", arguments: { petId: 999999 } });

  assert.equal(result.isError, true);
  assert.match(text(result), /404 not_found/);
  assert.match(text(result), /No pet found\./);
  assert.match(text(result), /Request id: stubrequestid/);
});

check("a bad API key is reported as an auth problem", async () => {
  const rogue = new Client({ name: "smoke-bad-key", version: "0" });

  await rogue.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [entry],
      env: { ...process.env, KB_API_KEY: "wrong", KB_API_BASE_URL: baseUrl },
    })
  );

  const result = await rogue.callTool({ name: "list_pets", arguments: {} });

  assert.equal(result.isError, true);
  assert.match(text(result), /401 authentication_failed/);
  assert.match(text(result), /Settings > API/);

  await rogue.close();
});

check("KB_RAW_RESPONSES=1 bypasses shaping", async () => {
  const raw = new Client({ name: "smoke-raw", version: "0" });

  await raw.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [entry],
      env: { ...process.env, KB_API_KEY: API_KEY, KB_API_BASE_URL: baseUrl, KB_RAW_RESPONSES: "1" },
    })
  );

  const pet = json(await raw.callTool({ name: "get_pet", arguments: { petId: 56008 } }));

  assert.equal(pet.tempPetId, 0, "raw mode should keep every column");
  assert.equal(pet.medicationNoon, "");

  await raw.close();
});

let baseUrl;

const api = await startStubApi();
const { port } = api.address();
baseUrl = `http://127.0.0.1:${port}/api/v1`;

client = new Client({ name: "smoke", version: "0" });

await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    env: { ...process.env, KB_API_KEY: API_KEY, KB_API_BASE_URL: baseUrl },
  })
);

let failed = 0;

for (const { name, fn } of checks) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`  FAIL ${name}`);
    console.log(`       ${error.message.split("\n").join("\n       ")}`);
  }
}

await client.close();
api.close();

console.log(
  failed === 0
    ? `\n${checks.length} checks passed.`
    : `\n${failed} of ${checks.length} checks failed.`
);

process.exit(failed === 0 ? 0 : 1);
