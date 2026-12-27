import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description:
    "Poll FullEnrich API v2 for the result of an enrichment batch and persist verified work emails to Postgres. Use only as a fallback when webhooks are unavailable locally; avoid polling more often than every 5-10 minutes.",
  inputSchema: z.object({
    enrichmentId: z.string().min(1),
  }),
  async execute({ enrichmentId }) {
    const { getFullEnrichBulkResult, parseFullEnrichContacts } = await import(
      "../lib/fullenrich.js"
    );
    const { query, isSuppressed } = await import("../lib/db.js");

    const payload = await getFullEnrichBulkResult(enrichmentId);
    const rawStatus = String(payload.status ?? "").toUpperCase();
    const isFinished =
      rawStatus === "FINISHED" ||
      rawStatus === "DONE" ||
      rawStatus === "COMPLETED" ||
      rawStatus === "CANCELED_CREDITS_INSUFFICIENT";

    if (!isFinished) {
      return {
        enrichmentId,
        status: rawStatus || "PROCESSING",
        updatedCount: 0,
        message: "Batch is still processing. Check again in 5-10 minutes.",
      };
    }

    const contacts = parseFullEnrichContacts(payload);
    let enrichedCount = 0;
    let noEmailCount = 0;
    let suppressedCount = 0;

    for (const contact of contacts) {
      if (!contact.leadId) continue;
      if (
        contact.email &&
        (await isSuppressed({
          email: contact.email,
          linkedinUrl: contact.linkedinUrl,
        }))
      ) {
        await query(
          `UPDATE leads SET status = 'suppressed', email = $1, email_status = $2 WHERE id = $3::bigint`,
          [contact.email, contact.emailStatus, contact.leadId],
        );
        suppressedCount += 1;
        continue;
      }

      if (
        contact.email &&
        (contact.emailStatus === "valid" || contact.emailStatus === "catch_all")
      ) {
        await query(
          `UPDATE leads
           SET email = $1,
               email_status = $2,
               linkedin_url = COALESCE(linkedin_url, $3),
               status = 'enriched',
               error_message = NULL
           WHERE id = $4::bigint
             AND status = 'enriching'`,
          [contact.email, contact.emailStatus, contact.linkedinUrl, contact.leadId],
        );
        enrichedCount += 1;
      } else {
        await query(
          `UPDATE leads
           SET email = COALESCE($1, email),
               email_status = $2,
               status = 'no_email'
           WHERE id = $3::bigint
             AND status = 'enriching'`,
          [contact.email, contact.emailStatus, contact.leadId],
        );
        noEmailCount += 1;
      }
    }

    await query(
      `UPDATE enrichment_batches
       SET status = 'completed',
           raw_summary = $1::jsonb,
           completed_at = NOW()
       WHERE enrichment_id = $2`,
      [
        JSON.stringify({
          rawStatus,
          totalReturned: contacts.length,
          enrichedCount,
          noEmailCount,
          suppressedCount,
        }),
        enrichmentId,
      ],
    );

    return {
      enrichmentId,
      status: rawStatus,
      totalReturned: contacts.length,
      enrichedCount,
      noEmailCount,
      suppressedCount,
    };
  },
});
