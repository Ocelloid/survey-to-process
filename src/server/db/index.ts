import fs from "node:fs";
import path from "node:path";
import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import { env } from "../env";
import * as schema from "./schema";

/**
 * The database is one SQLite file in `.data/`.
 * Tables are created on first access; there are no migrations.
 */

const DDL = `
CREATE TABLE IF NOT EXISTS process (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, xml TEXT NOT NULL,
  meta TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS survey (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, organization TEXT, payload TEXT NOT NULL, imported_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS person (
  id TEXT PRIMARY KEY, survey_id TEXT NOT NULL, ordinal INTEGER NOT NULL, pseudonym TEXT NOT NULL,
  display_name TEXT NOT NULL, position TEXT, level TEXT, has_tasks INTEGER NOT NULL, has_conditions INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS person_survey_idx ON person (survey_id);
CREATE TABLE IF NOT EXISTS extraction (
  id TEXT PRIMARY KEY, survey_id TEXT NOT NULL, person_id TEXT NOT NULL, kind TEXT NOT NULL,
  prompt_version INTEGER NOT NULL, result TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS extraction_person_kind_idx ON extraction (person_id, kind);
CREATE TABLE IF NOT EXISTS template (
  id TEXT PRIMARY KEY, survey_id TEXT NOT NULL, position INTEGER NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
  data TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS template_survey_idx ON template (survey_id);
CREATE TABLE IF NOT EXISTS prompt (
  key TEXT PRIMARY KEY, version INTEGER NOT NULL, system TEXT NOT NULL, user TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS prompt_version (
  id TEXT PRIMARY KEY, key TEXT NOT NULL, version INTEGER NOT NULL, system TEXT NOT NULL, user TEXT NOT NULL,
  note TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS llm_run (
  id TEXT PRIMARY KEY, prompt_key TEXT NOT NULL, prompt_version INTEGER NOT NULL, model TEXT NOT NULL,
  context TEXT, input TEXT NOT NULL, output TEXT, status TEXT NOT NULL, error TEXT,
  input_tokens INTEGER, output_tokens INTEGER, duration_ms INTEGER, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS llm_run_created_idx ON llm_run (created_at);
CREATE TABLE IF NOT EXISTS review (
  id TEXT PRIMARY KEY, process_id TEXT NOT NULL, title TEXT NOT NULL, created_at TEXT NOT NULL, closed_at TEXT
);
CREATE TABLE IF NOT EXISTS comment (
  id TEXT PRIMARY KEY, process_id TEXT NOT NULL, review_id TEXT, element_id TEXT, author TEXT NOT NULL,
  author_role TEXT, kind TEXT NOT NULL, text TEXT NOT NULL, resolved INTEGER NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS comment_process_idx ON comment (process_id);
CREATE TABLE IF NOT EXISTS job (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL,
  done INTEGER NOT NULL, total INTEGER NOT NULL, message TEXT, error TEXT, result TEXT,
  created_at TEXT NOT NULL, finished_at TEXT
);
`;

type Db = LibSQLDatabase<typeof schema>;

type Holder = { client: Client; db: Db; ready: Promise<void> };

const g = globalThis as unknown as { __stpDb?: Holder };

function init(): Holder {
  fs.mkdirSync(env.dataDir, { recursive: true });
  const file = path.join(env.dataDir, "survey-to-process.db");
  const client = createClient({ url: `file:${file}` });
  const db = drizzle(client, { schema });
  const ready = (async () => {
    await client.execute("PRAGMA journal_mode = WAL");
    const statements = DDL.split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const sql of statements) await client.execute(sql);
    // Jobs left “running” after a server restart are no longer being executed.
    await client.execute(
      "UPDATE job SET status = 'error', error = 'The server was restarted and the job was interrupted', finished_at = datetime('now') WHERE status = 'running'",
    );
  })();
  return { client, db, ready };
}

export async function getDb(): Promise<Db> {
  if (!g.__stpDb) g.__stpDb = init();
  await g.__stpDb.ready;
  return g.__stpDb.db;
}

export { schema };

export const nowIso = () => new Date().toISOString();
