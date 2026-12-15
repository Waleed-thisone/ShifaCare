import { z } from "zod";

// Zod-parsed environment. Defaults keep `next build` and local dev booting;
// production values come from real env vars (Vercel / .env).
const EnvSchema = z.object({
  CLINIC_TODAY: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default("2026-12-15"),
  DATABASE_URL: z.string().default("postgresql://postgres:postgres@localhost:5433/shifacare?connection_limit=1"),
  DIRECT_URL: z.string().default("postgresql://postgres:postgres@localhost:5433/shifacare"),
  SESSION_SECRET: z.string().default("dev-only-secret-set-SESSION_SECRET-in-production-0123456789"),
  AI_BASE_URL: z.string().default("https://openrouter.ai/api/v1"),
  AI_API_KEYS: z.string().default(""),
  AI_MODEL: z.string().default("meta-llama/llama-3.3-70b-instruct:free"),
  AI_FALLBACK_BASE_URL: z.string().default(""),
  AI_FALLBACK_API_KEY: z.string().default(""),
  AI_FALLBACK_MODEL: z.string().default(""),
  AI_DISABLED: z.string().default("false"),
  GEMINI_API_KEY: z.string().default(""),
  GEMINI_API_KEYS: z.string().default(""),
  GEMINI_MODEL: z.string().default(""),
});

export const env = EnvSchema.parse({
  CLINIC_TODAY: process.env.CLINIC_TODAY,
  DATABASE_URL: process.env.DATABASE_URL,
  DIRECT_URL: process.env.DIRECT_URL,
  SESSION_SECRET: process.env.SESSION_SECRET,
  AI_BASE_URL: process.env.AI_BASE_URL,
  AI_API_KEYS: process.env.AI_API_KEYS,
  AI_MODEL: process.env.AI_MODEL,
  AI_FALLBACK_BASE_URL: process.env.AI_FALLBACK_BASE_URL,
  AI_FALLBACK_API_KEY: process.env.AI_FALLBACK_API_KEY,
  AI_FALLBACK_MODEL: process.env.AI_FALLBACK_MODEL,
  AI_DISABLED: process.env.AI_DISABLED,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  GEMINI_API_KEYS: process.env.GEMINI_API_KEYS,
  GEMINI_MODEL: process.env.GEMINI_MODEL,
});

// Resolve effective AI settings: explicit AI_* wins; GEMINI_* fills the gaps.
const geminiKeys = [env.GEMINI_API_KEY, env.GEMINI_API_KEYS].filter(Boolean).join(",");
if (!env.AI_API_KEYS && geminiKeys) {
  env.AI_API_KEYS = geminiKeys;
  if (!process.env.AI_BASE_URL) env.AI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/";
  if (!process.env.AI_MODEL) env.AI_MODEL = env.GEMINI_MODEL || "gemini-2.5-flash";
}
