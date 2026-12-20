import { toItems } from "../services/paging.js";
import { memberRecord } from "./backend/browserPolicy.server.js";
import { currentSignedSpec, singleRow } from "./catalogueEvidence.server.js";

function startingPrice(tiers) {
  if (!Array.isArray(tiers)) return null;
  const prices = tiers.map((tier) => tier?.fob_usd).filter((price) => Number.isFinite(price) && price > 0);
  return prices.length ? Math.min(...prices) : null;
}

// The welcome page runs without a member. Keep all joins in the example
// product's dataset and never look up a real warehouse tag for this page.
export async function showcase(entities, productId, day) {
  const product = await singleRow(entities.Product, { product_id: productId, status: "live" });
  if (!product?.supplier_code || !product.category_code || typeof product.is_demo !== "boolean") return null;
  const is_demo = product.is_demo;
  const [settings, rawSupplier, category] = await Promise.all([
    singleRow(entities.AppSettings, { is_demo }),
    singleRow(entities.Supplier, { supplier_code: product.supplier_code, pipeline_stage: "live", is_demo }),
    singleRow(entities.Category, { code: product.category_code, is_live: true, is_demo }),
  ]);
  if (!settings || !rawSupplier || !category) return null;
  const supplier = memberRecord("Supplier", rawSupplier);
  if (!supplier.category_codes?.includes(category.code)) return null;
  const spec = await currentSignedSpec(entities, product, day);
  const samples =
    is_demo && spec
      ? toItems(
          await entities.SampleUnit.filter(
            {
              is_demo: true,
              product_id: productId,
              revision: spec.revision,
              status: "in_stock",
              is_master: false,
            },
            { sort: "unit_id", limit: 40 },
          ),
        ).filter((unit) => unit.unit_id && unit.shelf_location)
      : [];
  const [categoryList, productList, supplierList] = await Promise.all([
    entities.Category.filter({ is_demo, is_live: true }, { sort: "sort_order", limit: 20 }),
    entities.Product.filter({ is_demo, status: "live" }, { limit: 100 }),
    entities.Supplier.filter({ is_demo, pipeline_stage: "live" }, { limit: 200 }),
  ]);
  const suppliers = toItems(supplierList);
  const shelves = toItems(categoryList).map((row) => {
    const sources = suppliers.filter(
      (item) => Array.isArray(item.category_codes) && item.category_codes.includes(row.code),
    );
    const codes = new Set(sources.map((item) => item.supplier_code).filter(Boolean));
    return {
      code: row.code,
      name: row.name,
      suppliers: codes.size,
      products: toItems(productList)
        .filter((item) => item.category_code === row.code && codes.has(item.supplier_code))
        .slice(0, 3)
        .map((item) => ({
          name: item.name,
          supplier: item.supplier_code,
          moq: Number.isSafeInteger(item.moq) && item.moq > 0 ? item.moq : null,
          from: startingPrice(item.price_tiers),
        })),
    };
  });
  return { product, settings, supplier, category, spec, samples, shelves };
}
