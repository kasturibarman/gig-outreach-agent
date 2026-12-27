import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description:
    "Add an email address, company domain, or LinkedIn URL to the permanent suppression list and mark any matching leads as 'suppressed'. Use immediately for opt-outs, bounces, or companies to exclude.",
  inputSchema: z.object({
    email: z.string().email().optional(),
    domain: z.string().min(3).optional(),
    linkedinUrl: z.string().url().optional(),
    reason: z.string().min(2).max(200).default("manual"),
  }),
  async execute(input) {
    if (!input.email && !input.domain && !input.linkedinUrl) {
      throw new Error("Provide at least one of email, domain, or linkedinUrl.");
    }

    const { query, normalizeDomain } = await import("../lib/db.js");
    const email = input.email?.trim().toLowerCase() ?? null;
    const domain = normalizeDomain(input.domain);
    const linkedinUrl = input.linkedinUrl?.trim() ?? null;

    await query(
      `INSERT INTO suppression_list (email, domain, linkedin_url, reason)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO UPDATE SET reason = EXCLUDED.reason`,
      [email, domain, linkedinUrl, input.reason],
    );

    const updated = await query<{ id: string }>(
      `UPDATE leads
       SET status = 'suppressed'
       WHERE ($1::text IS NOT NULL AND LOWER(email) = $1)
          OR ($2::text IS NOT NULL AND LOWER(domain) = $2)
          OR ($3::text IS NOT NULL AND LOWER(linkedin_url) = LOWER($3))
       RETURNING id::text`,
      [email, domain, linkedinUrl],
    );

    return {
      suppressed: true,
      email,
      domain,
      linkedinUrl,
      reason: input.reason,
      matchingLeadsMarkedSuppressed: updated.length,
    };
  },
});
