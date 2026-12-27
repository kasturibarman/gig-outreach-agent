import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description:
    "Search Apollo.io for founders, COOs, and operations leaders at Indian gig-economy, quick-commerce, delivery, staffing, or fleet companies (default 11-500 employees). Deduplicates against Postgres leads and suppression_list, and saves new leads with status='found'. Does not consume Apollo enrichment credits.",
  inputSchema: z.object({
    bucket: z
      .enum(["delivery_qcomm", "services_staffing", "fleet_warehouse"])
      .describe(
        "Target sub-niche: delivery_qcomm (quick commerce, last mile, 3PL, dark stores), services_staffing (home/field services, blue collar, temp staffing), or fleet_warehouse (fleet, warehousing, facility ops).",
      ),
    page: z.number().int().min(1).max(50).optional().default(1),
    perPage: z.number().int().min(1).max(50).optional().default(20),
    customKeywords: z
      .array(z.string().min(1))
      .max(10)
      .optional()
      .describe("Optional override keyword tags for Apollo organization filter."),
    cities: z
      .array(z.string().min(1))
      .max(10)
      .optional()
      .describe("Optional Indian city filters; defaults to all of India."),
  }),
  async execute(input) {
    const { searchApolloFounders } = await import("../lib/apollo.js");
    const { upsertFoundLead } = await import("../lib/db.js");

    const locations = input.cities?.length
      ? input.cities.map((c) => (c.toLowerCase().includes("india") ? c : `${c}, India`))
      : ["India"];

    const searchResult = await searchApolloFounders({
      bucket: input.bucket,
      keywords: input.customKeywords,
      locations,
      page: input.page,
      perPage: input.perPage,
    });

    const insertedIds: string[] = [];
    let skippedDuplicateOrSuppressed = 0;

    for (const candidate of searchResult.leads) {
      const result = await upsertFoundLead({
        ...candidate,
        bucket: input.bucket,
      });
      if (result.inserted && result.id) {
        insertedIds.push(result.id);
      } else {
        skippedDuplicateOrSuppressed += 1;
      }
    }

    return {
      bucket: input.bucket,
      page: searchResult.page,
      totalMatchesInApollo: searchResult.totalEntries,
      fetchedFromApollo: searchResult.leads.length,
      insertedNewLeads: insertedIds.length,
      skippedDuplicateOrSuppressed,
      insertedLeadIds: insertedIds,
      keywordsUsed: searchResult.keywordsUsed,
    };
  },
});
