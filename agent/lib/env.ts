export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(
      `Missing required environment variable ${name}. Add it to .env (see .env.example).`,
    );
  }
  return value;
}

export function getDailyLeadLimit(): number {
  const raw = Number.parseInt(process.env.DAILY_LEAD_LIMIT ?? "15", 10);
  if (!Number.isFinite(raw) || raw < 1) return 15;
  return Math.min(raw, 100);
}

export function getPublicWebhookUrl(): string | undefined {
  const base = process.env.PUBLIC_WEBHOOK_BASE_URL?.trim();
  if (!base) return undefined;
  return `${base.replace(/\/+$/, "")}/eve/v1/fullenrich/webhook`;
}

export function getSenderSignature(): {
  senderEmail: string;
  senderName: string;
  companyName: string;
  proofPoint: string;
} {
  return {
    senderEmail: requireEnv("GMAIL_SENDER_EMAIL"),
    senderName: process.env.SENDER_NAME?.trim() || "Founder",
    companyName: process.env.COMPANY_NAME?.trim() || "our team",
    proofPoint: process.env.PROOF_POINT?.trim() || "",
  };
}
