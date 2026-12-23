import { test } from "node:test";
import assert from "node:assert/strict";
import { readerAddress, readHandoff, handoffCatalogue } from "../../src/lib/handoffPreview.server.js";
import { memberPreviewResponse } from "../../src/lib/memberPreview.server.js";

const member = "postgresql://postgres@127.0.0.1:55432/member_qa_" + "a".repeat(32);
const day = "2026-12-20";
const sample = {
  id: "P-1",
  supplier: "S-5",
  name: "Jug",
  category: "Tableware",
  colour: "Blue",
  visit: "2026-11-10",
  revision: "R2",
  signed: "2026-11-15",
  brisbane: 1,
  sydney: 2,
  days: null,
  moq: 10,
  notes: "PRIVATE",
  document_ref: "PRIVATE",
  fees: "PRIVATE",
  unit_id: "PRIVATE",
};

test("handoff reads only a paired, role-restricted local database and always closes it", async () => {
  assert.equal(
    readerAddress(member),
    "postgresql://lotwise_handoff_reader@127.0.0.1:55432/handoff_qa_" + "a".repeat(32),
  );
  for (const address of [
    undefined,
    member + "?sslmode=disable",
    member.replace("127.0.0.1", "example.test"),
    member.replace("postgres@", "staff@"),
    member.replace("member_qa_", "public_"),
    member.replace("55432", "65536"),
  ]) {
    assert.throws(() => readerAddress(address));
  }
  let closed = false;
  await assert.rejects(
    readHandoff(member, () => ({
      query: async () => {
        throw new Error("unavailable");
      },
      end: async () => {
        closed = true;
      },
    })),
  );
  assert.equal(closed, true);
});
test("only explicit fields and eligible hubs reach a rehearsal member", () => {
  const hubs = new Map([
    ["BNE", { is_active: true }],
    ["SYD", null],
  ]);
  const result = handoffCatalogue([sample, { ...sample, id: "P-2", visit: "2026-11-11" }], hubs, day);
  assert.equal(result.suppliers.length, 1);
  assert.equal(result.suppliers[0].visit, "2026-11-11");
  assert.equal(result.products[0].samples, 1);
  assert.deepEqual(result.products[0].availability, [{ hub: "BNE", colour: "Blue", count: 1 }]);
  assert.equal(handoffCatalogue([sample], new Map(), day).products[0].samples, 0);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
});
test("duplicate identifiers, invalid sign-off dates and bad counts block the entire read", () => {
  for (const patch of [
    { id: "P-1" },
    { supplier: "" },
    { visit: "2027-01-01" },
    { signed: "2026-02-29" },
    { signed: "2027-01-01" },
    { colour: "" },
    { moq: 0 },
    { brisbane: -1 },
    { sydney: 1.5 },
  ]) {
    assert.throws(() => handoffCatalogue([sample, { ...sample, id: "P-2", ...patch }], new Map(), day));
  }
});
test("disabled, signed out, ambiguous, non-demo and unpaid identities never reach the reader", async () => {
  const user = { id: "test", email: "buyer@example.test", membership_active: true };
  const profile = {
    user_email: user.email,
    is_demo: true,
    payment_status: "settled",
    status: "active",
    paid_until: "2099-01-01",
  };
  let calls = 0;
  const read = async () => {
    calls++;
    throw new Error("PRIVATE");
  };
  const get =
    (people, who = user) =>
    () => ({
      auth: { me: async () => who },
      entities: {
        MemberProfile: { filter: async () => people },
        Hub: { filter: async () => [] },
      },
    });
  for (const [enabled, client, status] of [
    [false, get([profile]), 404],
    [true, get([], null), 401],
    [true, get([profile, profile]), 403],
    [true, get([{ ...profile, is_demo: false }]), 403],
    [true, get([{ ...profile, payment_status: "due" }]), 403],
    [true, get([profile], { ...user, membership_active: false }), 403],
  ]) {
    assert.equal((await memberPreviewResponse(enabled, client, "catalogue", read)).status, status);
  }
  assert.equal(calls, 0);
  const bad = await memberPreviewResponse(true, get([profile]), "catalogue", read);
  assert.equal(bad.status, 503);
  assert.equal(await bad.json(), null);
  assert.equal(calls, 1);
});

import { publicationResponse } from "../../src/lib/publication.server.js";
test("review API stays closed with missing flags or a non-rehearsal database", async () => {
  const request = new Request("https://example.test/api/publication");
  let calls = 0;
  const unexpected = () => {
    calls++;
    throw new Error("PRIVATE");
  };
  for (const [enabled, url, status] of [
    [false, member, 404],
    [true, member.replace("127.0.0.1", "example.test"), 503],
  ]) {
    const result = await publicationResponse(request, enabled, url, unexpected, unexpected);
    assert.equal(result.status, status);
    assert.equal(await result.json(), null);
    assert.match(result.headers.get("cache-control"), /no-store/);
  }
  assert.equal(calls, 0);
});
