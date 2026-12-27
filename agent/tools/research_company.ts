import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description:
    "Fetch a lead's public company website (homepage, /about, /careers, /blog, /news) to extract concrete India gig-economy signals (Hub Manager / Shift Lead hiring, dark store expansion, new cities, rider/fleet ops). Saves research_json in Postgres and updates status to 'researched' (or 'skipped_no_hook' if no concrete signal is found and no externalHook was supplied).",
  inputSchema: z.object({
    leadId: z.string().min(1),
    externalHookSummary: z
      .string()
      .optional()
      .describe(
        "Optional verified fact discovered via web search (e.g., funding news or city launch). Only pass verified facts.",
      ),
    externalSourceUrl: z.string().url().optional(),
  }),
  async execute({ leadId, externalHookSummary, externalSourceUrl }) {
    const { query } = await import("../lib/db.js");
    const { researchCompanySite } = await import("../lib/research.js");

    const rows = await query<{
      id: string;
      company_name: string;
      domain: string | null;
      city: string | null;
    }>(
      `SELECT id::text, company_name, domain, city
       FROM leads
       WHERE id = $1::bigint
       LIMIT 1`,
      [leadId],
    );

    const lead = rows[0];
    if (!lead) {
      throw new Error(`Lead ${leadId} not found.`);
    }
    if (!lead.domain && !externalHookSummary) {
      await query(
        `UPDATE leads SET status = 'skipped_no_hook', error_message = 'Missing domain and external hook' WHERE id = $1::bigint`,
        [leadId],
      );
      return {
        leadId,
        status: "skipped_no_hook",
        reason: "No company domain available to research.",
      };
    }

    const siteResult = lead.domain
      ? await researchCompanySite(lead.domain)
      : {
          domain: "",
          pagesFetched: [],
          roleSignals: [],
          expansionSignals: [],
          citiesMentioned: [],
          hasStrongSignal: false,
          primarySourceUrl: null,
        };

    const hasSignal = siteResult.hasStrongSignal || Boolean(externalHookSummary);
    const nextStatus = hasSignal ? "researched" : "skipped_no_hook";

    const researchRecord = {
      companyName: lead.company_name,
      domain: siteResult.domain || lead.domain,
      roleSignals: siteResult.roleSignals,
      expansionSignals: siteResult.expansionSignals,
      citiesMentioned: siteResult.citiesMentioned,
      externalHookSummary: externalHookSummary ?? null,
      primarySourceUrl: externalSourceUrl ?? siteResult.primarySourceUrl,
      pagesFetchedCount: siteResult.pagesFetched.length,
      pagesSnippets: siteResult.pagesFetched.slice(0, 3),
      researchedAt: new Date().toISOString(),
    };

    await query(
      `UPDATE leads
       SET research_json = $1::jsonb,
           status = $2,
           error_message = NULL
       WHERE id = $3::bigint`,
      [JSON.stringify(researchRecord), nextStatus, leadId],
    );

    return {
      leadId,
      status: nextStatus,
      ...researchRecord,
    };
  },
});
