import { defineChannel, POST } from "eve/channels";

export default defineChannel({
  routes: [
    POST("/eve/v1/fullenrich/webhook", async (request) => {
      const rawBody = await request.text();
      const signature = request.headers.get("x-signature-sha1");

      const { verifyFullEnrichSignature, parseFullEnrichContacts } =
        await import("../lib/fullenrich.js");
      if (!verifyFullEnrichSignature(rawBody, signature)) {
        return Response.json(
          { error: "Invalid or missing X-Signature-SHA1 signature" },
          { status: 401 },
        );
      }

      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(rawBody) as Record<string, unknown>;
      } catch {
        return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
      }

      const { query, isSuppressed } = await import("../lib/db.js");
      const contacts = parseFullEnrichContacts(payload);
      const enrichmentId =
        typeof payload.enrichment_id === "string"
          ? payload.enrichment_id
          : typeof payload.id === "string"
            ? payload.id
            : null;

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
            `UPDATE leads
             SET status = 'suppressed', email = $1, email_status = $2
             WHERE id = $3::bigint`,
            [contact.email, contact.emailStatus, contact.leadId],
          );
          suppressedCount += 1;
          continue;
        }

        if (
          contact.email &&
          (contact.emailStatus === "valid" ||
            contact.emailStatus === "catch_all")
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
            [
              contact.email,
              contact.emailStatus,
              contact.linkedinUrl,
              contact.leadId,
            ],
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

      if (enrichmentId) {
        await query(
          `UPDATE enrichment_batches
           SET status = 'completed',
               raw_summary = $1::jsonb,
               completed_at = NOW()
           WHERE enrichment_id = $2`,
          [
            JSON.stringify({
              totalReturned: contacts.length,
              enrichedCount,
              noEmailCount,
              suppressedCount,
            }),
            enrichmentId,
          ],
        );
      }

      return Response.json({
        ok: true,
        enrichmentId,
        totalReturned: contacts.length,
        enrichedCount,
        noEmailCount,
        suppressedCount,
      });
    }),
  ],
});
