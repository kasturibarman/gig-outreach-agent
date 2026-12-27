import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { defineAgent } from "eve";

const ollama = createOpenAICompatible({
  name: "ollama",
  baseURL: process.env.OLLAMA_BASE_URL || "http://localhost:11434/v1",
  includeUsage: true,
});

const parsedContext = Number.parseInt(
  process.env.OLLAMA_CONTEXT_LENGTH ?? "16384",
  10,
);

export default defineAgent({
  defaultTools: false,
  model: ollama(process.env.OLLAMA_MODEL || "qwen3:4b"),
  modelContextWindowTokens:
    Number.isFinite(parsedContext) && parsedContext >= 8192
      ? parsedContext
      : 16_384,
});
