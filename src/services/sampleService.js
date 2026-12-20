import { base44 } from "@/api/base44Client";
import { listHubs } from "./hubService.js";
import { catalogueRows } from "./cataloguePages.js";
import { toItems } from "@/services/paging";
import {
  getMySamples,
  getSampleEligibility,
  recordDecision,
  requestSample,
} from "@/lib/sample-fns";

/** Every sample rule runs on the server; these only call it. */
export const fetchEligibility = (productId, colour) =>
  getSampleEligibility({ data: { product_id: productId, ...(colour ? { colour } : {}) } });

export const submitSampleRequest = (productId, colour) =>
  requestSample({ data: { product_id: productId, ...(colour ? { colour } : {}) } });

export const submitDecision = (payload) => recordDecision({ data: payload });

export const fetchMySamples = () => getMySamples();

export const HUB_CITY = { BNE: "Brisbane", SYD: "Sydney" };

/** Sample requests for the signed-in member. */
export async function listMyRequests(email) {
  if (!email) return [];
  const page = await base44.entities.SampleRequest.filter(
    { user_email: email },
    { sort: "-created_date", limit: 50 }
  );
  return toItems(page);
}

async function memberUnits(query) {
  const hubs = (await listHubs()).map((hub) => hub.hub_code);
  if (!hubs.length) return [];
  return catalogueRows(base44.entities.SampleUnit, { ...query, hub_code: { $in: hubs } }, "-created_date");
}

/** Sample units of one product, across active hubs. */
export async function listUnitsForProduct(productId) {
  return memberUnits({ product_id: productId });
}

/** Sample units for a set of products, both hubs. */
export async function listUnitsForProducts(productIds) {
  if (!productIds?.length) return [];
  return memberUnits({ product_id: { $in: productIds } });
}

/** Staff: the units on one hub's shelf. */
export async function listHubUnits(hubCode) {
  const query = {};
  if (hubCode && hubCode !== "ALL") query.hub_code = hubCode;
  const page = await base44.entities.SampleUnit.filter(query, { limit: 100 });
  return toItems(page);
}