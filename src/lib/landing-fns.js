import { showcase } from "./publicCatalogue.server.js";
import { today } from "./samples.server.js";
import { createServerFn } from "@tanstack/react-start";
import { toItems } from "@/services/paging";
import { landedLines, orderLines, SHEET_QUANTITIES } from "@/lib/landedSheet";

/** The product the landing page holds up as its example. */
const SHOWCASE_PRODUCT_ID = "PC-CN014-0087";
const SHOWCASE_ORDER_QTY = 5000;

const EMPTY = {
  settings: null,
  product: null,
  supplier: null,
  category: null,
  spec: null,
  unit: null,
  sheets: [],
  order: null,
  shelves: [],
};

/**
 * The plan prices the public join page quotes. Three numbers, nothing else:
 * AppSettings itself stays shut behind a membership.
 */
export const getPublicPlans = createServerFn({ method: "GET" }).handler(async ({ context }) => {
  const db = context.getBase44().asServiceRole;
  const settings = toItems(await db.entities.AppSettings.list({ limit: 1 }))[0] ?? null;
  return {
    starter_quarter_price_aud: settings?.starter_quarter_price_aud ?? null,
    monthly_price_aud: settings?.monthly_price_aud ?? null,
    annual_price_aud: settings?.annual_price_aud ?? null,
    sample_fee_aud: settings?.sample_fee_aud ?? null,
  };
});

export const getLandingData = createServerFn({ method: "GET" }).handler(async ({ context }) => {
  // A showcase for signed-out visitors: a deliberate public read, mapped field
  // by field below, so it runs with the service role rather than a member's.
  const db = context.getBase44().asServiceRole;
  const example = await showcase(db.entities, SHOWCASE_PRODUCT_ID, today());
  if (!example) return EMPTY;
  const { settings, product, supplier, category, spec, samples, shelves } = example;
  const unit = samples[0] ?? null;

  return {
    settings: {
      fx: settings.fx_usd_to_aud,
      brokerFee: settings.broker_fee_aud,
      inspection: settings.inspection_fee_aud,
      depositRate: settings.deposit_rate,
      commissionRate: settings.supplier_commission_rate,
      buyerFeeRate: settings.buyer_service_fee_rate,
      gstRate: settings.gst_rate,
      dutyRate: settings.default_duty_rate_no_origin_cert,
      dispatchDays: settings.dispatch_business_days,
      decisionDays: settings.decision_days,
      sampleFee: settings.sample_fee_aud,
      starterPrice: settings.starter_quarter_price_aud,
      monthlyPrice: settings.monthly_price_aud,
      annualPrice: settings.annual_price_aud,
    },
    product: {
      id: product.product_id,
      name: product.name,
      short: product.short_description,
      port: product.incoterm_port,
      rev: product.current_spec_revision,
      moq: product.moq,
      leadDays: product.lead_time_days,
      chafta: Boolean(product.has_chafta_origin_cert),
      hsCode: product.hs_code_indicative,
      freight: product.freight_aud_per_unit_estimate,
    },
    supplier: supplier
      ? {
          code: supplier.supplier_code,
          type: supplier.supplier_type,
          city: supplier.city,
          province: supplier.province,
          lines: supplier.production_lines,
          staff: supplier.staff_count,
          score: supplier.verification_score,
          capability: supplier.score_capability,
          quality: supplier.score_quality,
          communication: supplier.score_communication,
          compliance: supplier.score_compliance,
          exportScore: supplier.score_export,
          exportingSince: supplier.exporting_since_year,
          checks: supplier.checks_passed ?? [],
          visited: supplier.visit_date,
          filmed: supplier.filmed_date,
          headline: supplier.headline,
          chapters: supplier.video_chapters ?? [],
        }
      : null,
    category: category ? { code: category.code, name: category.name } : null,
    spec: spec
      ? {
          rev: spec.revision,
          signed: spec.signed_date,
          materials: spec.materials,
          dimensions: spec.dimensions_mm,
          weight: spec.weight_g,
          finish: spec.finish,
          colour: spec.colour_pantone,
          tolerances: spec.tolerances,
          packaging: spec.packaging,
          labelling: spec.labelling,
        }
      : null,
    unit: unit
      ? {
          id: unit.unit_id,
          label: String(unit.unit_id).split("-").pop(),
          of: samples.length,
          shelf: unit.shelf_location,
          hub: unit.hub_code,
          colour: unit.colour,
          status: unit.status,
        }
      : null,
    sheets: SHEET_QUANTITIES.map((qty) => ({
      qty,
      unit: landedLines(product, settings, qty),
      order: orderLines(product, settings, qty),
    })),
    order: orderLines(product, settings, SHOWCASE_ORDER_QTY),
    shelves,
  };
});
