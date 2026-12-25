import path from "node:path";

/** Settings come from the environment; Next.js loads `.env.local` on its own. */

const text = (name: string): string | undefined => process.env[name]?.trim() || undefined;

const number = (name: string, fallback: number, max: number): number => {
  const n = Number(text(name) ?? fallback);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : fallback;
};

export const env = {
  /** Folder with the SQLite file. */
  get dataDir(): string {
    return path.resolve(process.cwd(), text("DATA_DIR") ?? ".data");
  },
  llm: {
    /** Without a key the app replays the answers recorded for the bundled sample. */
    get mode(): "live" | "recorded" {
      return text("OPENAI_API_KEY") ? "live" : "recorded";
    },
    get apiKey(): string | undefined {
      return text("OPENAI_API_KEY");
    },
    get baseUrl(): string {
      return (text("OPENAI_BASE_URL") ?? "https://api.openai.com/v1").replace(/\/+$/, "");
    },
    get model(): string {
      return text("LLM_MODEL") ?? "gpt-5.5";
    },
    get reasoningEffort(): string {
      return text("LLM_REASONING") ?? "low";
    },
    get concurrency(): number {
      return Math.max(1, number("LLM_CONCURRENCY", 4, 8));
    },
    get retryDelayMs(): number {
      return number("LLM_RETRY_DELAY_MS", 1500, 60_000);
    },
  },
};
