import { readFileSync, writeFileSync } from "node:fs";

// Include only environment-specific, non-secret identifiers. The restricted
// database password belongs in the managed connector, never in a config file.
const { FIELD_HYPERDRIVE_ID: id, FIELD_SUPABASE_URL: url, FIELD_PUBLISHABLE_KEY: key } = process.env;
if (
  !/^[a-f0-9]{32}$/.test(id) ||
  !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) ||
  !/^sb_publishable_[\w-]+$/.test(key)
) {
  throw Error("Supply the staging Hyperdrive ID, Supabase URL and publishable key.");
}
const config = JSON.parse(readFileSync("field/wrangler.jsonc", "utf8"));
config.hyperdrive = [{ binding: "FIELD_DB", id }];
Object.assign(config.vars, { FIELD_SUPABASE_URL: url, FIELD_PUBLISHABLE_KEY: key });
if (process.env.FIELD_VERIFY === "1") config.vars.FIELD_VERIFY = "1";
writeFileSync("field/wrangler.staging.jsonc", JSON.stringify(config, null, 2) + "\n");
