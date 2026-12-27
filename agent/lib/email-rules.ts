const BANNED_PHRASES = [
  "middle man",
  "middleman",
  "hope this finds you",
  "hope this email finds you",
  "impressed by",
  "game-changer",
  "game changer",
  "revolutionize",
  "synergy",
  "reaching out",
  "unlock",
  "just circling back",
  "cutting-edge",
];

export interface EmailValidationResult {
  valid: boolean;
  issues: string[];
  wordCount: number;
}

export function validateColdEmail(input: {
  subject: string;
  body: string;
  followUpBody: string;
  hookUsed: string;
}): EmailValidationResult {
  const issues: string[] = [];

  const subjectWords = input.subject
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  if (subjectWords < 2 || subjectWords > 6) {
    issues.push(
      `Subject should be 2-6 words (got ${subjectWords}). Keep it 2-4 lowercase words.`,
    );
  }
  if (input.subject !== input.subject.toLowerCase()) {
    issues.push("Subject must be lowercase.");
  }

  const bodyWords = input.body.trim().split(/\s+/).filter(Boolean).length;
  if (bodyWords < 45 || bodyWords > 120) {
    issues.push(
      `Body should be 65-95 words (hard bounds 45-120, got ${bodyWords}).`,
    );
  }
  if (input.body.includes("!")) {
    issues.push("Remove exclamation marks from the body.");
  }
  if (/https?:\/\//i.test(input.body)) {
    issues.push("Do not include URLs/links in the first cold email.");
  }
  if (/^\s*[-*•]\s+/m.test(input.body)) {
    issues.push("Do not use bullet points in the first cold email.");
  }
  if (!input.hookUsed.trim() || input.hookUsed.trim().length < 10) {
    issues.push("hookUsed must name the specific verified signal referenced.");
  }

  const combinedLower = `${input.subject}\n${input.body}\n${input.followUpBody}`.toLowerCase();
  for (const phrase of BANNED_PHRASES) {
    if (combinedLower.includes(phrase)) {
      issues.push(`Contains banned phrase: "${phrase}".`);
    }
  }

  return {
    valid: issues.length === 0,
    issues,
    wordCount: bodyWords,
  };
}
