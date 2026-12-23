import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function exerciseDesk(main, origin, capture, { db, people }, load) {
  const endpoint = origin + "/api/publication";
  async function api(key, expected, command, session = people[key] ?? "test") {
    const res = await fetch(endpoint, {
      method: command ? "POST" : "GET",
      headers: {
        authorization: "Bearer " + key,
        "X-Review-Session": session,
        "Content-Type": "application/json",
      },
      body: command ? JSON.stringify(command) : undefined,
    });
    assert.equal(res.status, expected);
    assert.match(res.headers.get("cache-control"), /no-store/);
    const value = await res.json();
    if (expected !== 200) assert.equal(value, null);
    assert.doesNotMatch(JSON.stringify(value), /proof|PRIVATE|document_ref|@example|wholesale/);
    return value?.data;
  }
  assert.equal((await fetch(endpoint)).status, 401);
  for (const key of ["local-test", "lin", "staff"]) await api(key, 403);
  await api("review", 403, undefined, people.review2);
  await api("review", 400, { actor: people.review2, selections: [] });
  const state = await api("review", 200);
  assert.equal(state.products.length, 360);
  assert.equal(state.pending.filter((p) => p.stale).length, 2);
  const errors = [];
  const login = async (key) => {
    const ctx = await main
      .context()
      .browser()
      .newContext({
        viewport: { width: 390, height: 844 },
        serviceWorkers: "block",
        reducedMotion: "reduce",
      });
    await ctx.route("**/*", (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    );
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript((session) => localStorage.setItem("wholesale-auth", JSON.stringify(session)), {
      user: { id: people[key], email: key + "@example.test", role: "admin" },
      access_token: key,
      refresh_token: "fixture",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
    });
    await page.goto(origin + "/publication");
    await page.getByText(/Awaiting review/).waitFor();
    return page;
  };
  const click = (p, name) => p.getByRole("button", { name, exact: true }).first().click();
  const author = await login("review");
  await click(author, "Prepare");
  await author.getByRole("checkbox").first().check();
  await author.getByRole("searchbox").fill("L-360");
  await author.getByRole("checkbox").check();
  await author.getByText(/2 selected · 0 omitted/).waitFor();
  await capture("prepare", author);
  // Simulate an acknowledged insert whose HTTP reply is lost.
  await author.route(
    endpoint,
    async (route) => {
      assert.equal((await route.fetch()).status(), 200);
      await route.abort();
    },
    { times: 1 },
  );
  await click(author, "Submit for review");
  await click(author, "Retry request");
  await author.getByText("Proposal sent for independent review.").waitFor();
  await click(author, "Inspect");
  await author.getByText(/Another publisher must/).waitFor();
  assert.equal(await author.getByRole("button", { name: "Approve catalogue" }).count(), 0);
  const waiting = (await api("review", 200)).pending;
  assert.equal(waiting.length, 3);
  await api("review", 409, {
    request: randomUUID(),
    proposal: waiting[0].id,
    action: "approve",
    reason: "Self approval",
  });
  await author.context().close();
  const publisher = await login("review2");
  await click(publisher, "Inspect");
  await publisher.getByText(/2 selected · 2 suppliers/).waitFor();
  const reason = async (text) => {
    await publisher.getByLabel("Reason").fill(text);
    await publisher.getByRole("checkbox").check();
  };
  await reason("Verified both synthetic selections");
  await capture("review", publisher);
  await click(publisher, "Approve catalogue");
  await publisher.getByText("Approved in the local rehearsal.").waitFor();
  assert.equal((await load()).products.length, 2);
  await db.query("update warehouse.specs set status='superseded' where ref='L-360'");
  await click(publisher, "Refresh");
  await publisher.getByText(/1 of 2 approved products visible/).waitFor();
  await publisher.locator("summary").click();
  await capture("queue", publisher);
  assert.equal((await load()).products.length, 1);
  await click(publisher, "Inspect");
  await reason("Rebuild against the latest catalogue");
  await click(publisher, "Return proposal");
  await publisher.getByText("Returned in the local rehearsal.").waitFor();
  await click(publisher, "Review active version");
  await reason("Hold for a new signed revision");
  await click(publisher, "Withdraw catalogue");
  await publisher.getByText("Withdrawn in the local rehearsal.").waitFor();
  assert.equal((await load()).products.length, 0);
  await click(publisher, "History");
  await publisher.getByText("Hold for a new signed revision").waitFor();
  await capture("decisions", publisher);
  await db.query("update field.staff set active=false where id=$1", [people.review2]);
  await click(publisher, "Refresh");
  await publisher.getByText(/unavailable for this account/).waitFor();
  await db.query("update field.staff set active=true where id=$1", [people.review2]);
  await publisher.context().close();
  assert.deepEqual(errors, []);
  console.log(
    "PASS staff queue, role checks, interrupted submission, independent review, live hold, return, withdrawal and revoked access",
  );
}
