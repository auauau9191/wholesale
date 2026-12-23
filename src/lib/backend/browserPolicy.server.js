import { scopedHistoryRead } from "../memberHistory.server.js";
import { ENTITIES } from "./schema.js";
import { catalogueFilm, recordedChecks } from "../catalogueEvidence.server.js";
import { ORDER_STATUS } from "../orderStatus.js";

// A second boundary at the generic browser API. The scoped entity layer
// still controls ownership and writes. Never send open-ended extra columns
// or staff fields to buyers, even if they appear on an otherwise public row.
const common = ["id", "created_date", "updated_date", "is_demo"];
const fields = new Map(
  Object.entries({
    User: "role email full_name hub_code membership_active admin_locale",
    MemberProfile:
      "user_email business_name abn abn_valid phone street suburb state postcode plan plan_started_on paid_until payment_status status",
    SampleUnit: "product_id hub_code is_master colour revision status",
    SampleRequest:
      "request_no user_email product_id unit_id hub_code paid_with fee_aud status carrier tracking_number dispatched_on delivered_on decision decision_reason decision_notes decision_due",
    Order:
      "order_no user_email product_id supplier_code spec_revision sample_request_no colour quantity unit_fob_usd fx_rate goods_aud buyer_fee_aud inspection_aud total_aud deposit_aud balance_aud delivery_route container_no status inspection_attempts credits_granted timeline",
    CreditLedger: "user_email change reason related_id sample_request_no",
    Hub: "hub_code name city state serves_states fallback_rank is_active",
    Category: "code name risk_tier sort_order is_live compliance_notes",
    Product:
      "product_id supplier_code category_code name short_description photo_urls colours moq lead_time_days price_tiers incoterm_port freight_aud_per_unit_estimate current_spec_revision hs_code_indicative has_chafta_origin_cert safety_flags biosecurity_flags test_reports master_hub status stock_flags",
    Supplier:
      "supplier_code headline supplier_type province city exporting_since_year staff_count production_lines category_codes verification_score score_capability score_quality score_communication score_compliance score_export checks_passed visit_date filmed_date video_url video_chapters pipeline_stage",
    AppSettings:
      "fx_usd_to_aud buyer_service_fee_rate supplier_commission_rate deposit_rate non_circumvention_months inspection_fee_aud broker_fee_aud sample_fee_aud decision_days dispatch_business_days starter_quarter_price_aud monthly_price_aud annual_price_aud default_duty_rate_no_origin_cert gst_rate order_sample_credits swap_credit_days sample_fee_credit_back_days",
  }).map(([name, keys]) => [name, new Set([...common, ...keys.split(" ")])]),
);

const structured = {
  "Order.timeline": ["status", "at"],
  "Product.test_reports": ["name", "expires_on"],
  "Product.colours": ["name", "hex"],
  "Product.price_tiers": ["min_qty", "max_qty", "fob_usd"],
  "Supplier.video_chapters": ["title", "start_seconds"],
};
const scalar = (value) => ["number", "boolean", "string"].includes(typeof value) || value === null;
const fail = (status = 403) => {
  throw Object.assign(new Error(status === 403 ? "Forbidden" : "Bad request"), { status });
};
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function memberValue(name, key, value) {
  if (key === "admin_locale") return ["en", "tr"].includes(value) ? value : undefined;
  if (ENTITIES[name].fields[key]?.type !== "array") return scalar(value) ? value : undefined;
  if (!Array.isArray(value)) return [];
  const allowed = structured[name + "." + key];
  if (!allowed) return value.filter((v) => typeof v === "string");
  return value
    .filter(record)
    .filter(
      (item) =>
        key !== "timeline" ||
        (typeof item.status === "string" &&
          Object.hasOwn(ORDER_STATUS, item.status) &&
          typeof item.at === "string" &&
          Number.isFinite(Date.parse(item.at))),
    )
    .map((item) => Object.fromEntries(allowed.filter((k) => scalar(item[k])).map((k) => [k, item[k]])));
}

export function memberRecord(name, row) {
  if (!record(row)) return null;
  const result = {};
  for (const key of fields.get(name) || []) {
    if (!Object.hasOwn(row, key)) continue;
    const value = memberValue(name, key, row[key]);
    if (value !== undefined) result[key] = value;
  }
  if (name === "Order" && typeof row.approved_unit_id === "string") {
    const tag = /^[A-Z0-9]+-[A-Z0-9]+-[A-Z0-9]+-(S[0-9]{2,6})$/.exec(row.approved_unit_id);
    if (tag) result.approved_unit_short = tag[1];
  }
  if (name === "Supplier") {
    const day = new Date().toISOString().slice(0, 10);
    result.checks_passed = recordedChecks(row, day);
    const film = catalogueFilm(row, day);
    if (film) result.video_url = film;
    else {
      delete result.video_url;
      delete result.video_chapters;
    }
  }
  return result;
}

function checkFilter(filter, allow, depth = 0) {
  if (filter == null) return;
  if (!record(filter) || depth > 12) fail(400);
  for (const [key, value] of Object.entries(filter)) {
    if (["$and", "$or", "$nor"].includes(key)) {
      if (!Array.isArray(value)) fail(400);
      for (const nested of value) checkFilter(nested, allow, depth + 1);
    } else if (!allow.has(key) || structuredHasPrivateValues(key)) fail();
  }
}

function structuredHasPrivateValues(key) {
  return [
    "timeline",
    "test_reports",
    "colours",
    "price_tiers",
    "video_chapters",
    "checks_passed",
    "video_url",
  ].includes(key);
}

function checkQuery(op, args, allow) {
  if (op === "filter") checkFilter(args[0], allow);
  if (op !== "filter" && op !== "list") return;
  const options = args[op === "list" ? 0 : 1];
  const sort = record(options) ? options.sort : options;
  if (sort == null) return;
  if (typeof sort !== "string") fail(400);
  for (const term of sort.split(",")) {
    const field = term.trim().replace(/^-/, "");
    if (!allow.has(field) || structuredHasPrivateValues(field)) fail();
  }
}

function personalPatch(input) {
  if (!record(input)) fail(400);
  for (const [key, value] of Object.entries(input)) {
    if (key === "full_name" && typeof value === "string" && value.length <= 200) continue;
    if (key === "admin_locale" && ["en", "tr"].includes(value)) continue;
    fail();
  }
  return input;
}

const reads = new Set(["get", "filter", "list"]);
const actions = new Set([...reads, "create", "bulkCreate", "update", "updateMany", "delete", "deleteMany"]);
export async function browserOperation(client, body) {
  if (!record(body) || (body.args !== undefined && !Array.isArray(body.args))) fail(400);
  const { op, entity: name, args = [] } = body;
  const user = await client.auth.me();
  if (!user?.id) fail(401);
  if (op === "me") return memberRecord("User", user);
  if (op === "updateMe") return memberRecord("User", await client.auth.updateMe(personalPatch(args[0])));
  if (!actions.has(op) || typeof name !== "string" || !Object.hasOwn(ENTITIES, name)) fail(400);
  const admin = user.role === "admin";
  const hub = ["BNE", "SYD", "ALL"].includes(user.hub_code);
  const staff = admin || (hub && ["Container", "SampleUnit", "Hub"].includes(name));
  if (!admin && !reads.has(op) && name !== "User") fail();
  if (name === "User" && !reads.has(op)) {
    if (op === "updateMany" || op === "deleteMany") fail();
    if (!admin) {
      if (op !== "update" || args[0] !== user.id) fail();
      personalPatch(args[1]);
    }
    // Authentication links are managed only by confirmed server sign-ins.
    const changes = op === "bulkCreate" ? args[0] : [op === "update" ? args[1] : args[0]];
    if (!Array.isArray(changes) || changes.some((c) => record(c) && Object.hasOwn(c, "auth_id"))) fail();
  }
  if (!staff) {
    const allowed = fields.get(name);
    if (!allowed) {
      if (!reads.has(op)) fail();
      // Preserve the entity API's ordinary empty result for staff-only lists.
      if (op === "get") fail(404);
      const options = args[op === "list" ? 0 : 1];
      return record(options) ? { items: [], has_more: false, next_cursor: null } : [];
    }
    checkQuery(op, args, allowed);
  }
  const personal = !staff && ["Order", "SampleRequest", "CreditLedger"].includes(name);
  const data = personal
    ? await scopedHistoryRead(client, name, user.email, op, args)
    : await client.entities[name][op](...args);
  if (staff) return data;
  const project = (row) => memberRecord(name, row);
  if (Array.isArray(data)) return data.map(project);
  if ((op === "filter" || op === "list") && Array.isArray(data?.items))
    return { items: data.items.map(project), has_more: data.has_more, next_cursor: data.next_cursor };
  return project(data);
}

export async function databaseResponse(request, getClient) {
  const reply = (data, status = 200) =>
    Response.json(data, {
      status,
      headers: {
        "Cache-Control": "private, no-store",
        Vary: "Authorization",
        "X-Content-Type-Options": "nosniff",
      },
    });
  try {
    const body = await request.json().catch(() => null);
    if (!record(body)) fail(400);
    const data = await browserOperation(getClient(), body);
    return reply({ data: data ?? null });
  } catch (error) {
    const status = [400, 401, 403, 404, 409, 429, 503].includes(error?.status) ? error.status : 500;
    // Raw pg errors may carry record values. Report only a fixed category.
    const message =
      {
        400: "Bad request",
        401: "Sign in required",
        403: "Forbidden",
        404: "Record not found",
        409: "Record changed",
        429: "Please try again later",
        503: "Service unavailable",
      }[status] || "Server error";
    if (status >= 500) console.error("[api/db] request failed", status);
    return reply({ message }, status);
  }
}
