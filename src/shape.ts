/**
 * Response tidying.
 *
 * The API already camel-cases its JSON and drops nulls, but the pet and
 * customer records still carry a lot of sparse, wide columns: fifteen
 * medication slots, four dietary columns, fifteen consent booleans, five
 * address lines. Handed to a model verbatim that is mostly empty strings.
 *
 * These helpers fold the wide columns into small structures and drop blanks.
 * Nothing is invented and nothing meaningful is discarded - `false` and `0`
 * survive, because "not paid" and "no pets" are answers. Set KB_RAW_RESPONSES=1
 * to bypass all of this and see exactly what the API returned.
 */

type Json = Record<string, unknown>;

const isPlainObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Drop null, undefined, empty strings and empty containers, recursively. */
export function compact(value: unknown): unknown {
  if (Array.isArray(value)) {
    const items = value.map(compact).filter((item) => item !== undefined);

    return items.length ? items : undefined;
  }

  if (isPlainObject(value)) {
    const result: Json = {};

    for (const [key, raw] of Object.entries(value)) {
      const cleaned = compact(raw);

      if (cleaned !== undefined) result[key] = cleaned;
    }

    return Object.keys(result).length ? result : undefined;
  }

  if (value === null || value === undefined) return undefined;

  if (typeof value === "string") {
    const trimmed = value.trim();

    return trimmed === "" ? undefined : trimmed;
  }

  return value;
}

function text(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;

  const trimmed = value.trim();

  return trimmed === "" ? undefined : trimmed;
}

/** Remove `duplicate` when it says the same thing as `primary`. */
function dropIfSame(record: Json, primary: string, duplicate: string): void {
  const a = text(record[primary]);
  const b = text(record[duplicate]);

  if (a && b && a.toLowerCase() === b.toLowerCase()) delete record[duplicate];
}

/**
 * Pets carry five medication slots, each with an am/noon/pm column. Fold them
 * into a list of the slots that are actually in use.
 */
function foldMedication(pet: Json): void {
  const doses: Json[] = [];

  for (let slot = 1; slot <= 5; slot += 1) {
    // Slot 1 has no numeric suffix: medication, medicationNoon, medicationPm.
    const prefix = slot === 1 ? "medication" : "medication" + slot;

    const am = text(pet[prefix]);
    const noon = text(pet[prefix + "Noon"]);
    const pm = text(pet[prefix + "Pm"]);

    delete pet[prefix];
    delete pet[prefix + "Noon"];
    delete pet[prefix + "Pm"];

    if (am || noon || pm) doses.push(compact({ slot, am, noon, pm }) as Json);
  }

  if (doses.length) pet.medication = doses;
}

/** The four dietary columns become one object. */
function foldDiet(pet: Json): void {
  const diet = compact({
    general: pet.dietaryRequirements,
    am: pet.dietaryRequirementsAm,
    noon: pet.dietaryRequirementsNoon,
    pm: pet.dietaryRequirementsPm,
  });

  delete pet.dietaryRequirements;
  delete pet.dietaryRequirementsAm;
  delete pet.dietaryRequirementsNoon;
  delete pet.dietaryRequirementsPm;

  if (diet) pet.diet = diet;
}

export function shapePet(input: unknown): unknown {
  if (!isPlainObject(input)) return compact(input);

  const pet: Json = { ...input };

  foldMedication(pet);
  foldDiet(pet);

  // The pet record carries several pairs of columns that hold the same value.
  dropIfSame(pet, "species", "petType");
  dropIfSame(pet, "sex", "gender");
  dropIfSame(pet, "microchip", "microchipNumber");

  // Internal plumbing that means nothing outside the KennelBooker database.
  delete pet.tempPetId;
  delete pet.kennelId;

  return compact(pet);
}

/**
 * Newtonsoft's camel-case resolver leaves a leading acronym alone, so
 * `SMS_Accepts` serialises as `sMS_Accepts`. Read either spelling.
 */
function readFlag(record: Json, field: string): unknown {
  if (field in record) return record[field];

  const alternate = field.charAt(0).toUpperCase() + field.slice(1);

  return record[alternate];
}

function deleteFlag(record: Json, field: string): void {
  delete record[field];
  delete record[field.charAt(0).toUpperCase() + field.slice(1)];
}

/**
 * Customers carry fifteen consent booleans across three channels. List only
 * the permissions that have been granted; anything absent is not consented to.
 */
function foldConsent(customer: Json): void {
  const channels: Record<string, Record<string, string>> = {
    email: {
      email_Accepts: "any",
      email_Accepts_Receipts: "receipts",
      email_Accepts_Marketing: "marketing",
      email_Accepts_Booking_Reminders: "bookingReminders",
    },
    sms: {
      sMS_Accepts: "any",
      sMS_Accepts_Marketing: "marketing",
      sMS_Accepts_Booking_Reminders: "bookingReminders",
      sMS_Accepts_Booking_Price_Messages: "priceMessages",
    },
    push: {
      pushMessage_Accepts_Booking_Confirmations: "bookingConfirmations",
      pushMessage_Accepts_Booking_Reminders: "bookingReminders",
      pushMessage_Accepts_Booking_Receipts: "receipts",
      pushMessage_Accepts_Booking_Price_Due: "priceDue",
      pushMessage_Accepts_Marketing: "marketing",
      pushMessage_Accepts_Postcards: "postcards",
      pushMessage_Accepts_Direct_Messages: "directMessages",
    },
  };

  const consent: Record<string, string[]> = {};

  for (const [channel, fields] of Object.entries(channels)) {
    const granted: string[] = [];

    for (const [field, label] of Object.entries(fields)) {
      if (readFlag(customer, field) === true) granted.push(label);

      deleteFlag(customer, field);
    }

    if (granted.length) consent[channel] = granted;
  }

  if (Object.keys(consent).length) customer.consent = consent;
}

/** Five address lines plus a zip become one array of the lines in use. */
function foldAddress(customer: Json): void {
  const lines = [
    customer.address,
    customer.address1,
    customer.address2,
    customer.address3,
    customer.address4,
    customer.zipCode,
  ]
    .map(text)
    .filter((line): line is string => Boolean(line));

  delete customer.address;
  delete customer.address1;
  delete customer.address2;
  delete customer.address3;
  delete customer.address4;
  delete customer.zipCode;

  // De-duplicate: `address` is often a concatenation of the numbered lines.
  const unique = lines.filter(
    (line, index) =>
      lines.findIndex((other) => other.toLowerCase() === line.toLowerCase()) === index
  );

  if (unique.length) customer.address = unique;
}

export function shapeCustomer(input: unknown): unknown {
  if (!isPlainObject(input)) return compact(input);

  const customer: Json = { ...input };

  foldConsent(customer);
  foldAddress(customer);

  if (Array.isArray(customer.pets)) {
    customer.pets = customer.pets.map(shapePet).filter((pet) => pet !== undefined);
  }

  return compact(customer);
}

export function shapeBooking(input: unknown): unknown {
  if (!isPlainObject(input)) return compact(input);

  const booking: Json = { ...input };

  // The developer portal documents this field as `roomName`; the API returns
  // `roomAllocation`. Expose both spellings so neither reader is surprised.
  const room = text(booking.roomAllocation) ?? text(booking.roomName);

  delete booking.roomAllocation;

  if (room) booking.roomName = room;

  return compact(booking);
}

type Shaper = (input: unknown) => unknown;

/**
 * Apply a shaper to a response that may be a bare object, a bare array, or a
 * `PagedResult` envelope of `{ page, pageSize, totalRecords, totalPages, items }`.
 */
export function shapeResponse(payload: unknown, shaper: Shaper, raw: boolean): unknown {
  if (raw) return payload;

  if (Array.isArray(payload)) {
    return payload.map(shaper).filter((item) => item !== undefined);
  }

  if (isPlainObject(payload) && Array.isArray(payload.items)) {
    return {
      ...payload,
      items: payload.items.map(shaper).filter((item) => item !== undefined),
    };
  }

  return shaper(payload);
}
