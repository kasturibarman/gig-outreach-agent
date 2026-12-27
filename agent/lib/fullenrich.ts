import { createHmac, timingSafeEqual } from "node:crypto";
import { requireEnv } from "./env.js";

const FULLENRICH_BASE = "https://app.fullenrich.com/api/v2";

export interface FullEnrichContactInput {
  leadId: string;
  firstName: string;
  lastName: string;
  companyName: string;
  domain?: string | null;
  linkedinUrl?: string | null;
}

export interface FullEnrichParsedContact {
  leadId: string | null;
  email: string | null;
  emailStatus: "valid" | "catch_all" | "invalid" | "not_found" | "unknown";
  linkedinUrl: string | null;
  rawStatus: string;
}

export async function submitFullEnrichBulk(input: {
  batchName: string;
  webhookUrl?: string;
  contacts: FullEnrichContactInput[];
}): Promise<{ enrichmentId: string; submittedCount: number }> {
  const apiKey = requireEnv("FULLENRICH_API_KEY");
  if (input.contacts.length === 0) {
    throw new Error("Cannot submit an empty batch to FullEnrich.");
  }
  if (input.contacts.length > 100) {
    throw new Error("FullEnrich bulk API accepts at most 100 contacts per call.");
  }

  const payload: Record<string, unknown> = {
    name: input.batchName,
    data: input.contacts.map((c) => {
      const entry: Record<string, unknown> = {
        first_name: c.firstName,
        last_name: c.lastName === "-" ? "" : c.lastName,
        company_name: c.companyName,
        enrich_fields: ["contact.emails"],
        custom: { lead_id: String(c.leadId) },
      };
      if (c.domain) entry.domain = c.domain;
      if (c.linkedinUrl) entry.linkedin_url = c.linkedinUrl;
      return entry;
    }),
  };

  if (input.webhookUrl) {
    payload.webhook_url = input.webhookUrl;
  }

  const res = await fetch(
    `${FULLENRICH_BASE}/contact/enrich/bulk?silentFail=true`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(25_000),
    },
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `FullEnrich bulk submit failed (${res.status}): ${errText.slice(0, 400)}`,
    );
  }

  const json = (await res.json()) as {
    enrichment_id?: string;
    id?: string;
  };
  const enrichmentId = json.enrichment_id ?? json.id;
  if (!enrichmentId) {
    throw new Error(
      `FullEnrich response missing enrichment_id: ${JSON.stringify(json).slice(0, 300)}`,
    );
  }

  return {
    enrichmentId,
    submittedCount: input.contacts.length,
  };
}

export async function getFullEnrichBulkResult(
  enrichmentId: string,
): Promise<Record<string, unknown>> {
  const apiKey = requireEnv("FULLENRICH_API_KEY");
  const res = await fetch(
    `${FULLENRICH_BASE}/contact/enrich/bulk/${encodeURIComponent(enrichmentId)}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(20_000),
    },
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `FullEnrich bulk fetch failed (${res.status}): ${errText.slice(0, 400)}`,
    );
  }

  return (await res.json()) as Record<string, unknown>;
}

export function verifyFullEnrichSignature(
  rawBody: string,
  signatureHeader: string | null,
): boolean {
  if (!signatureHeader) return false;
  const secret = process.env.FULLENRICH_API_KEY?.trim();
  if (!secret) return false;

  const expected = createHmac("sha1", secret).update(rawBody, "utf8").digest("hex");
  const provided = signatureHeader.trim().toLowerCase();

  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(provided, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function normalizeEmailStatus(
  raw: string | undefined,
): FullEnrichParsedContact["emailStatus"] {
  const s = (raw ?? "").toUpperCase();
  if (s === "DELIVERABLE" || s === "VALID" || s === "OK") return "valid";
  if (s.includes("CATCH") || s === "HIGH_PROBABILITY" || s === "RISKY") {
    return "catch_all";
  }
  if (s === "INVALID" || s === "UNDELIVERABLE" || s === "BOUNCED") {
    return "invalid";
  }
  if (!s) return "unknown";
  return "unknown";
}

export function parseFullEnrichContacts(
  payload: Record<string, unknown>,
): FullEnrichParsedContact[] {
  const listCandidate =
    (Array.isArray(payload.datas) ? payload.datas : undefined) ??
    (Array.isArray(payload.data) ? payload.data : undefined) ??
    (Array.isArray(payload.contacts) ? payload.contacts : undefined) ??
    (payload.contact ? [payload.contact] : []);

  const results: FullEnrichParsedContact[] = [];
  for (const item of listCandidate) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const custom = (rec.custom ?? {}) as Record<string, unknown>;
    const leadId =
      typeof custom.lead_id === "string" && custom.lead_id.trim()
        ? custom.lead_id.trim()
        : null;

    const contactInfo = (rec.contact_info ?? rec.contact ?? rec) as Record<
      string,
      unknown
    >;
    const mostProbable = (contactInfo.most_probable_work_email ??
      contactInfo.most_probable_email) as Record<string, unknown> | undefined;
    const workEmails = Array.isArray(contactInfo.work_emails)
      ? (contactInfo.work_emails as Array<Record<string, unknown>>)
      : [];
    const emails = Array.isArray(contactInfo.emails)
      ? (contactInfo.emails as Array<Record<string, unknown>>)
      : [];

    const bestEntry = mostProbable ?? workEmails[0] ?? emails[0];
    const email =
      typeof bestEntry?.email === "string" && bestEntry.email.includes("@")
        ? bestEntry.email.trim().toLowerCase()
        : typeof contactInfo.email === "string" &&
            contactInfo.email.includes("@")
          ? contactInfo.email.trim().toLowerCase()
          : null;

    const rawStatus =
      typeof bestEntry?.status === "string"
        ? bestEntry.status
        : typeof rec.status === "string"
          ? rec.status
          : "";

    const profile = (rec.profile ?? {}) as Record<string, unknown>;
    const linkedinUrl =
      typeof profile.linkedin_url === "string"
        ? profile.linkedin_url
        : typeof rec.linkedin_url === "string"
          ? rec.linkedin_url
          : null;

    results.push({
      leadId,
      email,
      emailStatus: email ? normalizeEmailStatus(rawStatus) : "not_found",
      linkedinUrl,
      rawStatus,
    });
  }

  return results;
}
