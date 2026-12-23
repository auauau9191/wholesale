import { historyScope } from "../../src/lib/memberHistory.server.js";
import assert from "node:assert/strict";
import test from "node:test";
import {
  browserOperation,
  databaseResponse,
  memberRecord,
} from "../../src/lib/backend/browserPolicy.server.js";
import { userRecord } from "../../src/lib/backend/accountIdentity.server.js";
import { currentSignedSpec, catalogueFilm } from "../../src/lib/catalogueEvidence.server.js";
import { showcase } from "../../src/lib/publicCatalogue.server.js";

const day = "2026-10-02";
const buyer = { id: "u1", role: "user", email: "buyer@example.test" };

test("an existing link survives a returning login and changes require verification", async () => {
  const service = {
    entities: {
      User: { filter: async () => [buyer], update: async (id, patch) => ({ ...buyer, ...patch }) },
    },
  };
  const provider = { id: "provider", email: buyer.email };
  assert.deepEqual(await userRecord(service, provider, []), buyer);
  for (const identity of [
    { ...provider, email: "" },
    { ...provider, id: "" },
    { ...provider, email: "other@example.test" },
  ])
    await assert.rejects(userRecord(service, identity, []), { status: 403 });
  await assert.rejects(userRecord(service, provider, [buyer.email]), { status: 403 });
  assert.equal(
    (await userRecord(service, { ...provider, email_confirmed_at: day }, [buyer.email])).role,
    "admin",
  );
});

test("browser profile edits reject privileged changes, including mixed patches", async () => {
  const client = { auth: { me: async () => buyer, updateMe: async (patch) => ({ ...buyer, ...patch }) } };
  const patch = (data) => browserOperation(client, { op: "updateMe", args: [data] });
  assert.equal((await patch({ admin_locale: "en" })).admin_locale, "en");
  await assert.rejects(patch({ full_name: "Example", membership_active: true }), { status: 403 });
  await assert.rejects(
    browserOperation(client, { entity: "User", op: "update", args: ["u2", { full_name: "Wrong user" }] }),
    { status: 403 },
  );
  client.auth.me = async () => ({ ...buyer, role: "admin" });
  await assert.rejects(
    browserOperation(client, { entity: "User", op: "bulkCreate", args: [[{ auth_id: "new" }]] }),
    { status: 403 },
  );
});

test("only buyer-facing order events, profile fields and nested product data survive", () => {
  assert.deepEqual(memberRecord("Order", {approved_unit_id:"PC-CN014-0087-S07"}), {approved_unit_short:"S07"});
  assert.deepEqual(memberRecord("Order", {approved_unit_id:"PRIVATE"}), {});
  const event = { status: "shipped", at: "2026-01-01T00:00:00Z" };
  assert.deepEqual(
    memberRecord("Order", {
      order_no: "A",
      total_aud: 5,
      commission_rate: 0.2,
      inspection_report_url: "staff",
      timeline: [
        { ...event, note: "staff" },
        { ...event, status: "internal" },
        { ...event, at: "invalid" },
        null,
      ],
      unknown: "staff",
    }),
    { order_no: "A", total_aud: 5, timeline: [event] },
  );
  assert.deepEqual(
    memberRecord("Product", {
      name: "Cup",
      test_reports: [{ name: "Tests", url: "staff" }],
      colours: [{ name: "Blue", original: { value: "staff" } }],
      price_tiers: [{ min_qty: 1, fob_usd: 2, source: "staff" }],
    }),
    {
      name: "Cup",
      test_reports: [{ name: "Tests" }],
      colours: [{ name: "Blue" }],
      price_tiers: [{ min_qty: 1, fob_usd: 2 }],
    },
  );
  assert.deepEqual(
    memberRecord("MemberProfile", { status: "active", fraud_flags: ["staff"], notes: "staff" }),
    { status: "active" },
  );
  assert.deepEqual(memberRecord("SampleRequest", { request_no: "Q", hold_reasons: ["staff"] }), {
    request_no: "Q",
  });
});

test("browser API uses private responses for malformed, denied and failed requests", async () => {
  const request = (payload, status) =>
    databaseResponse(new Request("http://localhost/api/db", { method: "POST", body: payload }), () => ({
      auth: {
        me: async () => {
          throw Object.assign(new Error("private details"), { status });
        },
      },
    }));
  for (const [payload, status, expected] of [
    ["{", 0, 400],
    ["{}", 401, 401],
    ["{}", 503, 503],
    ["{}", 999, 500],
  ]) {
    const response = await request(payload, status);
    assert.equal(response.status, expected);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("vary"), "Authorization");
    assert.doesNotMatch(await response.text(), /private details/);
  }
});

test("member query fields and write operations are separately restricted", async () => {
  const client = { auth: { me: async () => buyer } };
  for (const body of [
    { op: "filter", entity: "Product", args: [{ $and: [{ $or: [{ test_reports: [] }] }] }] },
    { op: "list", entity: "Supplier", args: [{ sort: "city,-internal_notes" }] },
    { op: "delete", entity: "Order", args: ["id"] },
  ])
    await assert.rejects(browserOperation(client, body), { status: 403 });
  await assert.rejects(browserOperation(client, { op: "get", entity: "Container" }), { status: 404 });
  await assert.rejects(browserOperation(client, { op: "list", entity: "unknown" }), { status: 400 });
});

test("dated film embeds retain only supported player identifiers", () => {
  const film = (video_url, filmed_date = day) =>
    catalogueFilm({ visit_date: day, filmed_date, video_url }, day);
  assert.equal(
    film("https://youtu.be/Z392S31BcYd?private=details"),
    "https://www.youtube.com/embed/Z392S31BcYd",
  );
  assert.equal(film("https://player.vimeo.com/video/123456"), "https://vimeo.com/123456");
  assert.equal(film("https://vimeo.com/123456", "2026-12-01"), undefined);
  for (const url of [
    "https://files.example.test/private.mp4",
    "http://vimeo.com/123",
    "https://foo@vimeo.com/123",
    "invalid",
  ])
    assert.equal(film(url), undefined);
});

const product = {
  product_id: "P",
  current_spec_revision: "R2",
  status: "live",
  supplier_code: "S",
  category_code: "C",
  is_demo: false,
};
const signed = {
  product_id: "P",
  revision: "R2",
  status: "signed",
  signed_date: day,
  document_url: "https://files.example.test/private.pdf",
  is_demo: false,
};
const table = (...records) => ({
  filter: async (query, options) => {
    const rows = records.filter((row) => Object.entries(query).every(([k, v]) => row[k] === v));
    return { items: rows.slice(0, options.limit), has_more: rows.length > options.limit };
  },
});

test("signature evidence requires exactly one current revision in the same dataset", async () => {
  const find = (...rows) => currentSignedSpec({ SpecRevision: table(...rows) }, product, day);
  assert.equal(await find(signed, { ...signed, is_demo: true }), signed);
  assert.equal(await find(signed, signed), null);
  for (const change of [
    { status: "draft" },
    { revision: "R1" },
    { product_id: "Q" },
    { is_demo: true },
    { signed_date: "2026-02-30" },
    { signed_date: "2099-01-01" },
    { document_url: undefined },
    { document_url: "https://example.test/" },
  ])
    assert.equal(await find({ ...signed, ...change }), null);
});

test("public catalogue excludes inactive sources, staff notes and every real warehouse unit", async () => {
  const source = {
    supplier_code: "S",
    pipeline_stage: "live",
    category_codes: ["C"],
    checks_passed: ["staff"],
    visit_date: day,
  };
  const fixture = (is_demo) => {
    const scoped = (...rows) => table(...rows.map((row) => ({ ...row, is_demo })));
    return {
      Product: scoped(product, { ...product, product_id: "X", supplier_code: "hidden" }),
      Supplier: scoped(source, { ...source, supplier_code: "hidden", pipeline_stage: "screened" }),
      Category: scoped({ code: "C", is_live: true }),
      SpecRevision: scoped(signed),
      AppSettings: scoped({}),
    };
  };
  const real = fixture(false);
  const result = await showcase(real, "P", day);
  assert.deepEqual(result.samples, []);
  assert.deepEqual(result.supplier.checks_passed, []);
  assert.equal(result.shelves[0].products.length, 1);
  assert.equal(result.shelves[0].products[0].from, null);
  assert.equal(result.shelves[0].products[0].moq, null);
  const priced = table({ ...product, moq: 500, price_tiers: [{ fob_usd: 3 }, {}, { fob_usd: 2 }] });
  const [listing] = (await showcase({ ...real, Product: priced }, "P", day)).shelves[0].products;
  assert.equal(listing.from, 2);
  assert.equal(listing.moq, 500);
  for (const patch of [
    { Category: table({ code: "C", is_demo: false, is_live: false }) },
    { Supplier: table({ ...source, is_demo: true }) },
    { Product: table(product, product) },
    { Product: table({ ...product, status: "draft" }) },
  ])
    assert.equal(await showcase({ ...real, ...patch }, "P", day), null);
  const demo = fixture(true);
  const sample = {
    is_demo: true,
    unit_id: "unit",
    shelf_location: "A",
    product_id: "P",
    revision: "R2",
    is_master: false,
    status: "in_stock",
  };
  demo.SampleUnit = table(
    sample,
    { ...sample, is_master: true },
    { ...sample, is_demo: false },
    { ...sample, status: "reserved" },
    { ...sample, revision: "R1" },
  );
  assert.deepEqual((await showcase(demo, "P", day)).samples, [sample]);
  demo.SpecRevision = table();
  assert.deepEqual((await showcase(demo, "P", day)).samples, []);
});

test("personal history requires an unambiguous profile and keeps demo membership separate", async () => {
  const profile = { user_email: buyer.email, is_demo: true };
  const scope = (...rows) => historyScope({ entities: { MemberProfile: table(...rows) } }, buyer.email);
  assert.deepEqual(await scope(profile), profile);
  await assert.rejects(scope(), { status: 403 });
  await assert.rejects(scope(profile, { ...profile, is_demo: false }), { status: 403 });
  await assert.rejects(scope({ ...profile, is_demo: null }), { status: 403 });
});
