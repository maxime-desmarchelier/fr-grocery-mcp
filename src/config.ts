// Configuration: a JSON file (FR_GROCERY_CONFIG) lists the retailers, in order of preference.
// Without a file, only Super U is plugged in (its store is chosen on the site).

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { leclercSelectionSchema } from "./infrastructure/retailers/leclerc/selection.ts";

const interval = (ms: number) => z.number().int().min(0).max(60_000).default(ms);

const storeSchema = z.discriminatedUnion("retailer", [
  z.object({ minIntervalMs: interval(300), retailer: z.literal("superu") }),
  z.object({ minIntervalMs: interval(1000), retailer: z.literal("leclerc"), store: leclercSelectionSchema }),
]);

const fileSchema = z.object({
  chrome: z
    .object({
      port: z.number().int().min(1).max(65_535).default(9222),
      timeoutMs: z.number().int().min(1000).default(30_000),
    })
    .prefault({}),
  stores: z
    .array(storeSchema)
    .min(1)
    .refine((stores) => new Set(stores.map((s) => s.retailer)).size === stores.length, "duplicate retailer")
    .prefault([{ retailer: "superu" }]),
});

const envSchema = z.object({
  FR_GROCERY_CHROME_PORT: z.coerce.number().int().min(1).max(65_535).optional(),
  FR_GROCERY_CONFIG: z.string().min(1).optional(),
  FR_GROCERY_HTTP_ALLOWED_HOSTS: z
    .string()
    .transform((hosts) => hosts.split(",").map((h) => h.trim().toLowerCase()))
    .pipe(z.array(z.string().regex(/^[a-z0-9.-]+$/, "host names without port, separated by commas")))
    .optional(),
  FR_GROCERY_HTTP_HOST: z.string().min(1).default("127.0.0.1"),
  FR_GROCERY_HTTP_PORT: z.coerce.number().int().min(1).max(65_535).optional(),
  FR_GROCERY_STATE_DIR: z.string().min(1).optional(),
});

export type StoreConfig = z.infer<typeof storeSchema>;

export interface HttpConfig {
  readonly allowedHosts: readonly string[];
  /** Listening address. */
  readonly host: string;
  readonly port: number;
}

export interface Config {
  /** Debugging port of the Chrome logged in to the sites. */
  readonly chromePort: number;
  /** MCP over HTTP; null = stdio. */
  readonly http: HttpConfig | null;
  /** Maximum duration of a browser call. */
  readonly timeoutMs: number;
  /** Folder for choices remembered between sessions (Leclerc store). */
  readonly stateDir: string;
  readonly stores: readonly StoreConfig[];
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  readFile: (path: string) => string = (path) => readFileSync(path, "utf8"),
): Config {
  const vars = envSchema.safeParse(env);
  if (!vars.success) throw new Error(`Invalid configuration: ${z.prettifyError(vars.error)}`);
  const { FR_GROCERY_CONFIG: path, FR_GROCERY_STATE_DIR: stateDir, FR_GROCERY_CHROME_PORT: port } = vars.data;
  const { FR_GROCERY_HTTP_ALLOWED_HOSTS: allowedHosts = [], FR_GROCERY_HTTP_HOST: host } = vars.data;
  const httpPort = vars.data.FR_GROCERY_HTTP_PORT;

  let raw: unknown = {};
  if (path) {
    try {
      raw = JSON.parse(readFile(path));
    } catch (error) {
      throw new Error(`Unreadable configuration (${path}): ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const file = fileSchema.safeParse(raw);
  if (!file.success) throw new Error(`Invalid configuration (${path ?? "default"}): ${z.prettifyError(file.error)}`);

  return {
    chromePort: port ?? file.data.chrome.port,
    http: httpPort === undefined ? null : { allowedHosts, host, port: httpPort },
    stateDir: stateDir ?? join(homedir(), ".fr-grocery-mcp"),
    stores: file.data.stores,
    timeoutMs: file.data.chrome.timeoutMs,
  };
}
