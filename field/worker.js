import pg from "pg";
import { z } from "zod";
import { fileRequest, canRead, check, parse, reply } from "./media.js";
import { visitRequest } from "./visits.js";

function config(env) {
  const url = env.FIELD_SUPABASE_URL;
  const key = env.FIELD_PUBLISHABLE_KEY;
  check(
    env.FIELD_MODE === "staging" &&
      env.FIELD_STORAGE === "capped-postgres" &&
      env.FIELD_DATABASE_URL &&
      /^sb_publishable_[\w-]+$/.test(key),
    503,
    "setup",
  );
  const db = new URL(env.FIELD_DATABASE_URL);
  const ref = /^https:\/\/([a-z0-9]+)\.supabase\.co$/.exec(url)?.[1];
  const local = /^http:\/\/127\.0\.0\.1:\d+$/.test(url) && db.hostname === "127.0.0.1";
  const remote =
    ref &&
    ((db.hostname === "db." + ref + ".supabase.co" && db.username === "lotwise_field_worker") ||
      (db.hostname.endsWith(".pooler.supabase.com") && db.username === "lotwise_field_worker." + ref));
  check(local || (remote && !db.search), 503, "setup");
  return { url, key, local };
}

function database(env, local) {
  return new pg.Client({
    connectionString: env.FIELD_DATABASE_URL,
    ssl: local ? false : { rejectUnauthorized: true },
    connectionTimeoutMillis: 8000,
  });
}

async function handler(request, env) {
  const path = new URL(request.url).pathname;
  if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);
  const { url, key, local } = config(env);
  if (path === "/api/config" && request.method === "GET") {
    // Temporary launch check. Exposes no records or connection details.
    if (env.FIELD_VERIFY === "1") {
      const db = database(env, local);
      try {
        await db.connect();
        const ready = await db.query(
          "select 1 from field.media_budget where singleton and current_user = 'lotwise_field_worker'",
        );
        check(ready.rowCount === 1, 503, "setup");
      } catch (error) {
        const message = error.message || "";
        if (/tenant|user not found/i.test(message)) return reply({ error: "routing" }, 503);
        if (/certificat|ssl|tls/i.test(message)) return reply({ error: "tls" }, 503);
        if (/authentication/i.test(message)) return reply({ error: "login" }, 503);
        if (/timeout|timed out/i.test(message)) return reply({ error: "timeout" }, 503);
        if (/connect|network|closed|terminated|address/i.test(message))
          return reply({ error: "transport" }, 503);
        throw error;
      } finally {
        await db.end();
      }
      const auth = await fetch(url + "/auth/v1/health", { headers: { apikey: key } });
      check(auth.ok, 503, "auth-unavailable");
    }
    return reply({ url, key });
  }
  const authorization = request.headers.get("authorization");
  check(/^Bearer \S+$/i.test(authorization), 401, "session");
  const user = await fetch(url + "/auth/v1/user", { headers: { apikey: key, authorization } });
  check(user.ok, user.status >= 500 ? 503 : 401, user.status >= 500 ? "retry" : "session");
  const id = z.uuid().parse((await user.json()).id);
  const db = database(env, local);
  try {
    await db.connect();
    const staff = (await db.query("select id,code,role from field.staff where active and id=$1", [id]))
      .rows[0];
    check(staff, 403, "denied");
    if (path.startsWith("/api/files")) return await fileRequest(db, staff, request, path);
    if (path === "/api/visits" && request.method === "GET") {
      const visits = (
        await db.query(
          "select v.id, v.version, v.status, v.body, s.code as owner, v.updated_at," +
            " v.candidate_number as candidate, (select json_object_agg(u.product,u.product_number::text)" +
            " from field.units u where u.visit=v.id) as numbers," +
            " (select json_agg(json_build_object('version',e.version,'actor',a.code,'action',e.action," +
            " 'at',e.recorded_at,'note',e.note) order by e.version) from field.events e" +
            " join field.staff a on a.id=e.actor where e.visit=v.id) as history" +
            " from field.visits v join field.staff s on s.id=v.owner where " +
            canRead +
            " order by v.updated_at desc",
          [id, staff.role],
        )
      ).rows;
      return reply({ staff, visits });
    }
    const match = path.match(/^\/api\/visits\/([\da-f-]+)$/);
    if (match && request.method === "POST") {
      return await visitRequest(db, staff, z.uuid().parse(match[1]), await parse(request));
    }
    return reply({ error: "route" }, 404);
  } finally {
    await db.end();
  }
}

export default {
  async fetch(request, env) {
    try {
      return await handler(request, env);
    } catch (e) {
      if (e instanceof z.ZodError || e instanceof SyntaxError) return reply({ error: "invalid" }, 400);
      if (e.code === "LW064") return reply({ error: "quota" }, 413);
      if (e.code === "23505") return reply({ error: "conflict" }, 409);
      if (e.fieldError) return reply({ error: e.message }, e.fieldError);
      // Never log tokens, visit bodies, object keys or database connection details.
      console.error("Field request failed", e.name, e.code);
      return reply({ error: "retry" }, 503);
    }
  },
};
