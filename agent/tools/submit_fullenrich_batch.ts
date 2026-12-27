import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description:
    "Submit leads with status='found' from Postgres to FullEnrich API v2 bulk waterfall enrichment to obtain verified work emails. Marks submitted leads as status='enriching' with fullenrich_job_id. Results arrive asynchronously via /eve/v1/fullenrich/webhook (or poll later via check_fullenrich_batch).",
  inputSchema: z.object({
    limit: z
      .number()
      .int()
      .min(1)
      .max(100)
      .optional()
      .describe("Max leads to submit (defaults to remaining DAILY_LEAD_LIMIT)."),
    leadIds: z
      .array(z.string().min(1))
      .max(100)
      .optional()
      .describe("Optional specific lead IDs to enrich (must have status='found')."),
  }),
  async execute(input) {
    const { query, countDraftedToday } = await import("../lib/db.js");
    const { getDailyLeadLimit, getPublicWebhookUrl } = await import(
      "../lib/env.js"
    );
    const { submitFullEnrichBulk } = await import("../lib/fullenrich.js");

    const dailyLimit = getDailyLeadLimit();
    const draftedToday = await countDraftedToday();
    const requested = input.limit ?? Math.max(1, dailyLimit - draftedToday);
    const effectiveLimit = Math.min(requested, 100);

    const rows = input.leadIds?.length
      ? await query<{
          id: string;
          first_name: string;
          last_name: string;
          company_name: string;
          domain: string | null;
          linkedin_url: string | null;
        }>(
          `SELECT id::text, first_name, last_name, company_name, domain, linkedin_url
           FROM leads
           WHERE status = 'found'
             AND id = ANY($1::bigint[])
           ORDER BY created_at ASC
           LIMIT $2`,
          [input.leadIds, effectiveLimit],
        )
      : await query<{
          id: string;
          first_name: string;
          last_name: string;
          company_name: string;
          domain: string | null;
          linkedin_url: string | null;
        }>(
          `SELECT id::text, first_name, last_name, company_name, domain, linkedin_url
           FROM leads
           WHERE status = 'found'
           ORDER BY created_at ASC
           LIMIT $1`,
          [effectiveLimit],
        );

    if (rows.length === 0) {
      return {
        submitted: 0,
        enrichmentId: null,
        message: "No leads with status='found' are waiting for enrichment.",
      };
    }

    const webhookUrl = getPublicWebhookUrl();
    const batchName = `india-gig-${new Date().toISOString().slice(0, 10)}-${Date.now()}`;

    const { enrichmentId, submittedCount } = await submitFullEnrichBulk({
      batchName,
      webhookUrl,
      contacts: rows.map((r) => ({
        leadId: r.id,
        firstName: r.first_name,
        lastName: r.last_name,
        companyName: r.company_name,
        domain: r.domain,
        linkedinUrl: r.linkedin_url,
      })),
    });

    const ids = rows.map((r) => r.id);
    await query(
      `INSERT INTO enrichment_batches (enrichment_id, lead_count, status)
       VALUES ($1, $2, 'submitted')
       ON CONFLICT (enrichment_id) DO NOTHING`,
      [enrichmentId, submittedCount],
    );
    await query(
      `UPDATE leads
       SET status = 'enriching',
           fullenrich_job_id = $1,
           error_message = NULL
       WHERE id = ANY($2::bigint[])`,
      [enrichmentId, ids],
    );

    return {
      submitted: submittedCount,
      enrichmentId,
      leadIds: ids,
      webhookConfigured: Boolean(webhookUrl),
      webhookUrl: webhookUrl ?? null,
      note: webhookUrl
        ? "FullEnrich will POST results to your webhook automatically when finished."
        : "No PUBLIC_WEBHOOK_BASE_URL set. Wait 5-10 minutes, then call check_fullenrich_batch with this enrichmentId.",
    };
  },
});
