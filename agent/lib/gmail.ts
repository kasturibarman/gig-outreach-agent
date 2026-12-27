import { getSenderSignature, requireEnv } from "./env.js";

async function getGoogleAccessToken(): Promise<string> {
  const clientId = requireEnv("GOOGLE_CLIENT_ID");
  const clientSecret = requireEnv("GOOGLE_CLIENT_SECRET");
  const refreshToken = requireEnv("GOOGLE_REFRESH_TOKEN");

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `Google OAuth token refresh failed (${res.status}): ${errText.slice(0, 300)}`,
    );
  }

  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) {
    throw new Error("Google OAuth response did not include access_token.");
  }
  return json.access_token;
}

function encodeBase64Url(input: string): string {
  return Buffer.from(input, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function encodeMimeSubject(subject: string): string {
  const clean = sanitizeHeaderValue(subject);
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

export async function createGmailDraft(input: {
  to: string;
  subject: string;
  body: string;
}): Promise<{ draftId: string; messageId: string | null }> {
  const { senderEmail, senderName } = getSenderSignature();
  const accessToken = await getGoogleAccessToken();

  const fromHeader = `${sanitizeHeaderValue(senderName)} <${sanitizeHeaderValue(senderEmail)}>`;
  const rfc2822 = [
    `From: ${fromHeader}`,
    `To: ${sanitizeHeaderValue(input.to)}`,
    `Subject: ${encodeMimeSubject(input.subject)}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: 8bit",
    "",
    input.body.replace(/\r?\n/g, "\r\n"),
  ].join("\r\n");

  const res = await fetch(
    "https://gmail.googleapis.com/gmail/v1/users/me/drafts",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: { raw: encodeBase64Url(rfc2822) },
      }),
      signal: AbortSignal.timeout(15_000),
    },
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `Gmail drafts.create failed (${res.status}): ${errText.slice(0, 400)}`,
    );
  }

  const json = (await res.json()) as {
    id?: string;
    message?: { id?: string };
  };
  if (!json.id) {
    throw new Error("Gmail drafts.create response did not return draft id.");
  }

  return {
    draftId: json.id,
    messageId: json.message?.id ?? null,
  };
}
