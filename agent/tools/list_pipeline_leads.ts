import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description:
    "Inspect the outreach pipeline in Postgres: counts by status, drafted-today count vs DAILY_LEAD_LIMIT, and optionally return lead rows for a given status (e.g. 'enriched' or 'researched').",
  inputSchema: z.object({
    status: z
      .enum([
        "found",
        "enriching",
        "enriched",
        "no_email",
        "researched",
        "skipped_no_hook",
        "drafted",
        "sent",
        "suppressed",
      ])
      .optional(),
    limit: z.number().int().min(1).max(50).optional().default(20),
  }),
  async execute({ status, limit }) {
    const { query, getPipelineCounts, countDraftedToday } = await import(
      "../lib/db.js"
    );
    const { getDailyLeadLimit } = await import("../lib/env.js");

    const counts = await getPipelineCounts();
    const draftedToday = await countDraftedToday();
    const dailyLimit = getDailyLeadLimit();
    const remainingToday = Math.max(0, dailyLimit - draftedToday);

    const leads = status
      ? await query<{
          id: string;
          first_name: string;
          last_name: string;
          title: string | null;
          company_name: string;
          domain: string | null;
          linkedin_url: string | null;
          city: string | null;
          employee_count: number | null;
          bucket: string | null;
          email: string | null;
          email_status: string;
          fullenrich_job_id: string | null;
          research_json: Record<string, unknown> | null;
          email_subject: string | null;
          gmail_draft_id: string | null;
          status: string;
        }>(
          `SELECT id::text, first_name, last_name, title, company_name, domain,
                  linkedin_url, city, employee_count, bucket, email, email_status,
                  fullenrich_job_id, research_json, email_subject, gmail_draft_id, status
           FROM leads
           WHERE status = $1
           ORDER BY updated_at ASC
           LIMIT $2`,
          [status, limit],
        )
      : [];

    const activeBatches = await query<{
      enrichment_id: string;
      lead_count: number;
      status: string;
      created_at: string;
    }>(
      `SELECT enrichment_id, lead_count, status, created_at::text
       FROM enrichment_batches
       WHERE status = 'submitted'
       ORDER BY created_at DESC
       LIMIT 10`,
    );

    return {
      counts,
      dailyLimit,
      draftedToday,
      remainingToday,
      activeEnrichmentBatches: activeBatches,
      leads,
    };
  },
});
