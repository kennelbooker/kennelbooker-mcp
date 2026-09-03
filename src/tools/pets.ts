import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { KennelBookerClient } from "../client.js";
import type { Config } from "../config.js";
import { shapePet, shapeResponse } from "../shape.js";
import { fail, ok, pagedNote, pagingShape } from "./shared.js";

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

export function registerPetTools(
  server: McpServer,
  client: KennelBookerClient,
  config: Config
): void {
  const shape = (payload: unknown) =>
    shapeResponse(payload, shapePet, config.rawResponses);

  server.registerTool(
    "list_pets",
    {
      title: "List pets",
      description:
        "Search this kennel's pets. `search` matches the pet's name or its " +
        "owner's name, so it answers 'which dog is called Poppy' and 'what " +
        "pets does the Murphy family have'.\n\n" +
        "Returns a paged envelope: page, pageSize, totalRecords, totalPages, " +
        "items. Each pet carries breed, sex, microchip, vet and insurance " +
        "details, a `diet` object and a `medication` list of the dosing slots " +
        "in use. Fields not shown are empty on the record.",
      inputSchema: {
        search: z
          .string()
          .optional()
          .describe("Free text matched against the pet's name and its owner's name."),
        customerId: z
          .number()
          .int()
          .positive()
          .optional()
          .describe(
            "Only pets belonging to this customer. list_customer_pets does " +
              "the same thing without paging."
          ),
        species: z
          .string()
          .optional()
          .describe("Species, for example dog or cat. Configured per business."),
        breed: z.string().optional().describe("Breed, for example Labrador."),
        ...pagingShape,
      },
      annotations: { ...READ_ONLY, title: "List pets" },
    },
    async (args) => {
      try {
        const payload = await client.get("/pets", {
          "request.search": args.search,
          "request.customerId": args.customerId,
          "request.species": args.species,
          "request.breed": args.breed,
          "request.page": args.page,
          "request.pageSize": args.pageSize,
        });

        return ok(shape(payload), pagedNote(payload, "pets"));
      } catch (error) {
        return fail(error);
      }
    }
  );

  server.registerTool(
    "get_pet",
    {
      title: "Get a pet",
      description:
        "Fetch one pet by id, with its full care record: diet, medication " +
        "slots, allergies, medical and grooming notes, microchip and insurance.\n\n" +
        "If you have a name rather than an id, use list_pets first.",
      inputSchema: {
        petId: z.number().int().positive().describe("The numeric pet id."),
      },
      annotations: { ...READ_ONLY, title: "Get a pet" },
    },
    async (args) => {
      try {
        const payload = await client.get(`/pets/${args.petId}`);

        return ok(shape(payload));
      } catch (error) {
        return fail(error);
      }
    }
  );
}
