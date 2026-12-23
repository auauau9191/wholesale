import { createServerFn } from "@tanstack/react-start";
import { toItems } from "@/services/paging";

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
