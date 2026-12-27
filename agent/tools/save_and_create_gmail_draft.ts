import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description:
    "Validate a personalized cold email against strict quality rules, check suppression & daily cap, persist the draft in Postgres, and create a plain-text Gmail draft via users.drafts.create (never auto-sends). Idempotent: skips if gmail_draft_id already exists.",
  inputSchema: z.object({
    leadId: z.string().min(1),
    subject: z
      .string()
      .min(3)
      .describe("2-4 lowercase words, natural and specific."),
    body: z
      .string()
      .min(40)
      .describe("65-95 words plain text, no links, no exclamation marks."),
    followUpBody: z
      .string()
      .min(20)
      .describe("Short 2-line follow-up for 4 days later."),
    hookUsed: z
      .string()
      .min(10)
      .describe("The exact verified fact referenced in line 1."),
    dryRun: z
      .boolean()
      .optional()
      .default(false)
      .describe("Validate and save to Postgres without calling Gmail API."),
  }),
  async execute(input) {
    const { query, isSuppressed, countDraftedToday } = await import(
      "../lib/db.js"
    );
    const { validateColdEmail } = await import("../lib/email-rules.js");
    const { createGmailDraft } = await import("../lib/gmail.js");
    const { getDailyLeadLimit } = await import("../lib/env.js");

    const validation = validateColdEmail({
      subject: input.subject,
      body: input.body,
      followUpBody: input.followUpBody,
      hookUsed: input.hookUsed,
    });
    if (!validation.valid) {
      return {
        created: false,
        reason: "validation_failed",
        issues: validation.issues,
        wordCount: validation.wordCount,
      };
    }

    const rows = await query<{
      id: string;
      email: string | null;
      email_status: string;
      domain: string | null;
      linkedin_url: string | null;
      company_name: string;
      gmail_draft_id: string | null;
      status: string;
    }>(
      `SELECT id::text, email, email_status, domain, linkedin_url,
              company_name, gmail_draft_id, status
       FROM leads
       WHERE id = $1::bigint
       LIMIT 1`,
      [input.leadId],
    );

    const lead = rows[0];
    if (!lead) {
      throw new Error(`Lead ${input.leadId} not found.`);
    }
    if (lead.gmail_draft_id) {
      return {
        created: false,
        reason: "already_drafted",
        gmailDraftId: lead.gmail_draft_id,
      };
    }
    if (!lead.email || lead.email_status === "invalid" || lead.email_status === "not_found") {
      return {
        created: false,
        reason: "no_verified_email",
        emailStatus: lead.email_status,
      };
    }
    if (
      await isSuppressed({
        email: lead.email,
        domain: lead.domain,
        linkedinUrl: lead.linkedin_url,
      })
    ) {
      await query(
        `UPDATE leads SET status = 'suppressed' WHERE id = $1::bigint`,
        [lead.id],
      );
      return {
        created: false,
        reason: "suppressed",
      };
    }

    const draftedToday = await countDraftedToday();
    const dailyLimit = getDailyLeadLimit();
    if (!input.dryRun && draftedToday >= dailyLimit) {
      return {
        created: false,
        reason: "daily_limit_reached",
        draftedToday,
        dailyLimit,
      };
    }

    // Save drafted text first so copy is preserved even if Gmail call fails
    await query(
      `UPDATE leads
       SET email_subject = $1,
           email_body = $2,
           follow_up_body = $3,
           hook_used = $4
       WHERE id = $5::bigint`,
      [
        input.subject.trim(),
        input.body.trim(),
        input.followUpBody.trim(),
        input.hookUsed.trim(),
        lead.id,
      ],
    );

    if (input.dryRun) {
      return {
        created: false,
        dryRun: true,
        leadId: lead.id,
        companyName: lead.company_name,
        wordCount: validation.wordCount,
        message: "Email passed validation and was saved to Postgres (dryRun=true).",
      };
    }

    const { draftId } = await createGmailDraft({
      to: lead.email,
      subject: input.subject.trim(),
      body: input.body.trim(),
    });

    await query(
      `UPDATE leads
       SET gmail_draft_id = $1,
           status = 'drafted',
           error_message = NULL
       WHERE id = $2::bigint`,
      [draftId, lead.id],
    );

    return {
      created: true,
      leadId: lead.id,
      companyName: lead.company_name,
      to: lead.email,
      gmailDraftId: draftId,
      wordCount: validation.wordCount,
    };
  },
});
