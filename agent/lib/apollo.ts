import { requireEnv } from "./env.js";
import { normalizeDomain } from "./db.js";

export type GigBucket =
  | "delivery_qcomm"
  | "services_staffing"
  | "fleet_warehouse";

export const GIG_BUCKET_KEYWORDS: Record<GigBucket, string[]> = {
  delivery_qcomm: [
    "quick commerce",
    "last mile delivery",
    "hyperlocal",
    "food delivery",
    "dark store",
    "courier",
    "3pl",
  ],
  services_staffing: [
    "home services",
    "field service",
    "blue collar",
    "temp staffing",
    "shift work",
    "on-demand services",
    "gig economy",
  ],
  fleet_warehouse: [
    "fleet management",
    "warehousing",
    "facility management",
    "delivery operations",
    "workforce management",
  ],
};

export const DEFAULT_TITLES = [
  "Founder",
  "Co-founder",
  "CEO",
  "COO",
  "Head of Operations",
  "Head of Supply",
  "Head of Fleet",
  "VP Operations",
];

export const DEFAULT_EMPLOYEE_RANGES = ["11,50", "51,200", "201,500"];

export interface ApolloLeadCandidate {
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
}

interface ApolloOrganization {
  name?: string;
  primary_domain?: string;
  website_url?: string;
  estimated_num_employees?: number;
}

interface ApolloPerson {
  id?: string;
  first_name?: string;
  last_name?: string;
  last_name_obfuscated?: string;
  title?: string;
  linkedin_url?: string;
  city?: string;
  country?: string;
  organization_name?: string;
  organization?: ApolloOrganization;
}

interface ApolloSearchResponse {
  people?: ApolloPerson[];
  pagination?: {
    page?: number;
    per_page?: number;
    total_entries?: number;
    total_pages?: number;
  };
}

export async function searchApolloFounders(input: {
  bucket: GigBucket;
  keywords?: string[];
  titles?: string[];
  employeeRanges?: string[];
  locations?: string[];
  page?: number;
  perPage?: number;
}): Promise<{
  leads: ApolloLeadCandidate[];
  totalEntries: number;
  page: number;
  keywordsUsed: string[];
}> {
  const apiKey = requireEnv("APOLLO_API_KEY");
  const keywords = input.keywords?.length
    ? input.keywords
    : GIG_BUCKET_KEYWORDS[input.bucket];
  const titles = input.titles?.length ? input.titles : DEFAULT_TITLES;
  const employeeRanges = input.employeeRanges?.length
    ? input.employeeRanges
    : DEFAULT_EMPLOYEE_RANGES;
  const locations = input.locations?.length ? input.locations : ["India"];
  const page = Math.max(1, input.page ?? 1);
  const perPage = Math.min(Math.max(1, input.perPage ?? 20), 50);

  const url = new URL("https://api.apollo.io/api/v1/mixed_people/api_search");
  for (const tag of keywords) {
    url.searchParams.append("q_organization_keyword_tags[]", tag);
  }
  for (const range of employeeRanges) {
    url.searchParams.append("organization_num_employees_ranges[]", range);
  }
  for (const loc of locations) {
    url.searchParams.append("person_locations[]", loc);
    url.searchParams.append("organization_locations[]", loc);
  }
  url.searchParams.set("page", String(page));
  url.searchParams.set("per_page", String(perPage));

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "X-Api-Key": apiKey,
      "Content-Type": "application/json",
      Accept: "application/json",
      "Cache-Control": "no-cache",
    },
    body: JSON.stringify({
      person_titles: titles,
    }),
    signal: AbortSignal.timeout(20_000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `Apollo api_search failed (${res.status}): ${errText.slice(0, 400)}`,
    );
  }

  const data = (await res.json()) as ApolloSearchResponse;
  const people = data.people ?? [];

  const leads: ApolloLeadCandidate[] = [];
  for (const person of people) {
    const apolloId = person.id?.trim();
    const firstName = person.first_name?.trim();
    const lastName = (
      person.last_name ??
      person.last_name_obfuscated ??
      ""
    ).trim();
    const companyName = (
      person.organization?.name ??
      person.organization_name ??
      ""
    ).trim();

    if (!apolloId || !firstName || !companyName) continue;

    const domain = normalizeDomain(
      person.organization?.primary_domain ?? person.organization?.website_url,
    );

    leads.push({
      apolloId,
      firstName,
      lastName: lastName || "-",
      title: person.title?.trim() || null,
      companyName,
      domain,
      linkedinUrl: person.linkedin_url?.trim() || null,
      city: person.city?.trim() || null,
      country: person.country?.trim() || "India",
      employeeCount:
        typeof person.organization?.estimated_num_employees === "number"
          ? person.organization.estimated_num_employees
          : null,
    });
  }

  return {
    leads,
    totalEntries: data.pagination?.total_entries ?? leads.length,
    page: data.pagination?.page ?? page,
    keywordsUsed: keywords,
  };
}
