import type { Pool, QueryResultRow } from "pg";
import { requireEnv } from "./env.js";

export type LeadStatus =
  | "found"
  | "enriching"
  | "enriched"
  | "no_email"
  | "researched"
  | "skipped_no_hook"
  | "drafted"
  | "sent"
  | "suppressed";

export interface LeadRow {
  id: string;
  apollo_id: string | null;
  first_name: string;
  last_name: string;
  title: string | null;
  company_name: string;
  domain: string | null;
  linkedin_url: string | null;
  city: string | null;
  country: string;
  employee_count: number | null;
  bucket: string | null;
  email: string | null;
  email_status: string;
  fullenrich_job_id: string | null;
  research_json: Record<string, unknown> | null;
  email_subject: string | null;
  email_body: string | null;
  follow_up_body: string | null;
  hook_used: string | null;
  gmail_draft_id: string | null;
  status: LeadStatus;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

let poolInstance: Pool | null = null;

async function getPool(): Promise<Pool> {
  if (poolInstance) return poolInstance;
  const connectionString = requireEnv("DATABASE_URL");
  const useSsl =
    process.env.DATABASE_SSL === "true" ||
    /sslmode=require/i.test(connectionString);
  const { Pool: PgPool } = await import("pg");
  poolInstance = new PgPool({
    connectionString,
    max: 5,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
  });
  return poolInstance;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[],
): Promise<T[]> {
  const pool = await getPool();
  const result = await pool.query<T>(text, params);
  return result.rows;
}

export async function isSuppressed(input: {
  email?: string | null;
  domain?: string | null;
  linkedinUrl?: string | null;
}): Promise<boolean> {
  const email = input.email?.trim().toLowerCase() || null;
  const domain = normalizeDomain(input.domain);
  const linkedinUrl = input.linkedinUrl?.trim().toLowerCase() || null;
  if (!email && !domain && !linkedinUrl) return false;

  const rows = await query<{ hit: number }>(
    `SELECT 1 AS hit
     FROM suppression_list
     WHERE ($1::text IS NOT NULL AND LOWER(email) = $1)
        OR ($2::text IS NOT NULL AND LOWER(domain) = $2)
        OR ($3::text IS NOT NULL AND LOWER(linkedin_url) = $3)
     LIMIT 1`,
    [email, domain, linkedinUrl],
  );
  return rows.length > 0;
}

export function normalizeDomain(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  try {
    const withProtocol = /^https?:\/\//.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const host = new URL(withProtocol).hostname;
    return host.replace(/^www\./, "") || null;
  } catch {
    return trimmed.replace(/^www\./, "").split("/")[0] || null;
  }
}

export async function upsertFoundLead(input: {
  apolloId: string;
  firstName: string;
  lastName: string;
  title: string | null;
  companyName: string;
  domain: string | null;
  linkedinUrl: string | null;
  city: string | null;
  country: string;
  employeeCount: number | null;
  bucket: string;
}): Promise<{ inserted: boolean; id?: string }> {
  const domain = normalizeDomain(input.domain);
  if (await isSuppressed({ domain, linkedinUrl: input.linkedinUrl })) {
    return { inserted: false };
  }

  // Also avoid inserting another lead with the same LinkedIn URL
  if (input.linkedinUrl) {
    const existingByLinkedIn = await query<{ id: string }>(
      `SELECT id FROM leads WHERE LOWER(linkedin_url) = LOWER($1) LIMIT 1`,
      [input.linkedinUrl],
    );
    if (existingByLinkedIn.length > 0) {
      return { inserted: false };
    }
  }

  const rows = await query<{ id: string }>(
    `INSERT INTO leads (
       apollo_id, first_name, last_name, title, company_name, domain,
       linkedin_url, city, country, employee_count, bucket, status
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'found')
     ON CONFLICT (apollo_id) DO NOTHING
     RETURNING id`,
    [
      input.apolloId,
      input.firstName,
      input.lastName,
      input.title,
      input.companyName,
      domain,
      input.linkedinUrl,
      input.city,
      input.country,
      input.employeeCount,
      input.bucket,
    ],
  );
  if (rows.length === 0) return { inserted: false };
  return { inserted: true, id: String(rows[0].id) };
}

export async function countDraftedToday(): Promise<number> {
  const rows = await query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
     FROM leads
     WHERE status IN ('drafted', 'sent')
       AND updated_at >= (CURRENT_DATE AT TIME ZONE 'Asia/Kolkata')`,
  );
  return Number.parseInt(rows[0]?.count ?? "0", 10);
}

export async function getPipelineCounts(): Promise<Record<string, number>> {
  const rows = await query<{ status: string; count: string }>(
    `SELECT status, COUNT(*)::text AS count
     FROM leads
     GROUP BY status`,
  );
  const counts: Record<string, number> = {};
  for (const row of rows) {
    counts[row.status] = Number.parseInt(row.count, 10);
  }
  return counts;
}
