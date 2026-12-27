import { defineSchedule } from "eve/schedules";

export default defineSchedule({
  cron: "30 9 * * 1-5",
  timezone: "Asia/Kolkata",
  content: [
    "Run the daily India gig-industry founder outreach cycle:",
    "1. Call list_pipeline_leads (no status filter first) to check counts, remainingToday, and activeEnrichmentBatches.",
    "2. If remainingToday > 0 and there are leads with status='enriched', list them (limit=remainingToday).",
    "   For each enriched lead: call research_company(leadId) (and supplement with web_search only if needed to verify a real hiring/expansion/funding signal). If status becomes 'researched', draft a custom peer-to-peer founder email strictly following instructions.md and call save_and_create_gmail_draft. Stop if daily_limit_reached.",
    "3. Next, if total (found + enriching + enriched) leads is below dailyLimit, pick one India gig bucket (rotate across delivery_qcomm, services_staffing, fleet_warehouse), call search_apollo_founders with perPage=20, and then call submit_fullenrich_batch for the new found leads.",
    "4. Summarize counts clearly: drafted today, skipped_no_hook, newly found, submitted to FullEnrich, and any errors.",
  ].join("\n"),
});
