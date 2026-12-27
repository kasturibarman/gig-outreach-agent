import { normalizeDomain } from "./db.js";

const INDIA_CITIES = [
  "Bengaluru",
  "Bangalore",
  "Mumbai",
  "Delhi",
  "NCR",
  "Gurgaon",
  "Gurugram",
  "Noida",
  "Hyderabad",
  "Pune",
  "Chennai",
  "Kolkata",
  "Ahmedabad",
  "Jaipur",
  "Surat",
  "Kochi",
  "Lucknow",
  "Indore",
  "Chandigarh",
  "Nagpur",
  "Coimbatore",
  "Patna",
  "Bhopal",
];

const ROLE_SIGNAL_PATTERNS = [
  /hub manager/i,
  /station manager/i,
  /shift supervisor/i,
  /shift lead/i,
  /cluster manager/i,
  /city lead/i,
  /city head/i,
  /fleet lead/i,
  /fleet manager/i,
  /dark store manager/i,
  /store manager/i,
  /area manager/i,
  /operations manager/i,
  /rider retention/i,
  /delivery partner/i,
  /field supervisor/i,
];

const EXPANSION_PATTERNS = [
  /dark store/i,
  /new cit(y|ies)/i,
  /expand(ing|ed|s)?\s+(to|into|across)/i,
  /launch(ing|ed)?\s+(in|across)/i,
  /series [abc]/i,
  /seed round/i,
  /raised\s+(\$|₹|rs\.?|inr)/i,
  /10[\s-]*min(ute)?\s+delivery/i,
  /quick[\s-]*commerce/i,
  /fleet/i,
  /rider(s)?/i,
  /delivery partner(s)?/i,
  /field technician(s)?/i,
  /service partner(s)?/i,
  /warehouse/i,
  /fulfil+ment center/i,
];

function isBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === "localhost" ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    lower === "0.0.0.0" ||
    lower === "::1"
  ) {
    return true;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchPublicPage(
  url: string,
): Promise<{ url: string; text: string } | null> {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (isBlockedHost(parsed.hostname)) return null;

    const res = await fetch(url, {
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; FounderResearchBot/1.0)",
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;

    const finalHost = new URL(res.url).hostname;
    if (isBlockedHost(finalHost)) return null;

    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("text/html") && !contentType.includes("text/plain")) {
      return null;
    }

    const html = (await res.text()).slice(0, 200_000);
    const text = stripHtmlToText(html).slice(0, 6_000);
    if (text.length < 120) return null;
    return { url: res.url, text };
  } catch {
    return null;
  }
}

export interface CompanyResearchResult {
  domain: string;
  pagesFetched: Array<{ url: string; snippet: string }>;
  roleSignals: string[];
  expansionSignals: string[];
  citiesMentioned: string[];
  hasStrongSignal: boolean;
  primarySourceUrl: string | null;
}

export async function researchCompanySite(
  rawDomain: string,
): Promise<CompanyResearchResult> {
  const domain = normalizeDomain(rawDomain);
  if (!domain) {
    throw new Error(`Invalid company domain: ${rawDomain}`);
  }

  const candidatePaths = ["/", "/about", "/careers", "/blog", "/news"];
  const settled = await Promise.all(
    candidatePaths.map((p) => fetchPublicPage(`https://${domain}${p}`)),
  );
  const pages = settled.filter(
    (p): p is { url: string; text: string } => p !== null,
  );

  const roleSet = new Set<string>();
  const expansionSet = new Set<string>();
  const citySet = new Set<string>();
  let primarySourceUrl: string | null = pages[0]?.url ?? null;

  for (const page of pages) {
    for (const pattern of ROLE_SIGNAL_PATTERNS) {
      const match = pattern.exec(page.text);
      if (match) {
        roleSet.add(match[0]);
        if (!primarySourceUrl || page.url.includes("/careers")) {
          primarySourceUrl = page.url;
        }
      }
    }
    for (const pattern of EXPANSION_PATTERNS) {
      const match = pattern.exec(page.text);
      if (match) {
        expansionSet.add(match[0]);
      }
    }
    for (const city of INDIA_CITIES) {
      const re = new RegExp(`\\b${city}\\b`, "i");
      if (re.test(page.text)) {
        citySet.add(city === "Bangalore" ? "Bengaluru" : city);
      }
    }
  }

  const roleSignals = [...roleSet];
  const expansionSignals = [...expansionSet];
  const citiesMentioned = [...citySet];
  const hasStrongSignal =
    roleSignals.length > 0 ||
    expansionSignals.length > 0 ||
    citiesMentioned.length >= 2;

  return {
    domain,
    pagesFetched: pages.map((p) => ({
      url: p.url,
      snippet: p.text.slice(0, 1200),
    })),
    roleSignals,
    expansionSignals,
    citiesMentioned,
    hasStrongSignal,
    primarySourceUrl,
  };
}
