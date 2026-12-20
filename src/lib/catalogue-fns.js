import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import { memberRecord } from "./backend/browserPolicy.server.js";
import { singleRow, currentSignedSpec } from "./catalogueEvidence.server.js";
import { today } from "./samples.server.js";

// Product and compare need only the recorded date for this exact revision.
// Both lookups use the caller's scoped entities, including for staff viewers.
export const getMemberProduct = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ product_id: z.string().trim().min(1).max(80) }))
  .handler(async ({ data, context }) => {
    const { entities } = context.getBase44();
    const product = await singleRow(entities.Product, { product_id: data.product_id, status: "live" });
    if (!product) return null;
    const spec = await currentSignedSpec(entities, product, today());
    return { ...memberRecord("Product", product), spec_signed_on: spec?.signed_date ?? null };
  });
