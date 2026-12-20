import { toItems } from "../services/paging.js";
import { CHECKS } from "./supplier-rules.js";
import { calendarDate as date } from "./memberDates.js";

function hasDocument(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && url.pathname !== "/";
  } catch {
    return false;
  }
}

export function hasSignedEvidence(row, day) {
  return Boolean(
    row &&
    row.status === "signed" &&
    date(row.signed_date) &&
    row.signed_date <= day &&
    hasDocument(row.document_url),
  );
}

// Accept only known checklist wording. Imported rows predate the current
// console checklist. Never return arbitrary free text or private video URLs.
const visitChecks = [
  ...CHECKS,
  "Business licence matches the factory name",
  "Export records for the last 2 years",
  "Production lines seen running",
  "QC bench with written checks",
  "Packing area and carton marks",
  "Owner interviewed on camera",
];

export function recordedChecks(row, day) {
  if (!date(row.visit_date) || row.visit_date > day || !Array.isArray(row.checks_passed)) return [];
  return visitChecks.filter((check) => row.checks_passed.includes(check));
}

// Expose just the public player identifier. Discard query strings, storage
// locations and unrecognised hosts, and never turn a raw URL into an iframe.
export function catalogueFilm(row, day) {
  if (
    !date(row.visit_date) ||
    row.visit_date > day ||
    !date(row.filmed_date) ||
    row.filmed_date > day ||
    !row.video_url
  )
    return;
  try {
    const { protocol, username, password, host, pathname, searchParams } = new URL(row.video_url);
    if (protocol !== "https:" || username || password) return;
    let id;
    if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(host)) {
      id =
        pathname === "/watch" ? searchParams.get("v") : pathname.match(/^\/(?:embed|shorts)\/([\w-]+)$/)?.[1];
    } else if (host === "youtu.be") id = pathname.slice(1);
    else if (["vimeo.com", "www.vimeo.com", "player.vimeo.com"].includes(host)) {
      const number = pathname.match(/^\/(?:video\/)?(\d+)$/)?.[1];
      if (number) return "https://vimeo.com/" + number;
    }
    if (typeof id === "string" && /^[\w-]{11}$/.test(id)) return "https://www.youtube.com/embed/" + id;
  } catch {
    return;
  }
}

export async function singleRow(entity, query) {
  const page = await entity.filter(query, { limit: 2 });
  const rows = toItems(page);
  return rows.length === 1 && !page?.has_more ? rows[0] : null;
}

export async function currentSignedSpec(entities, product, day) {
  if (
    !product?.product_id ||
    typeof product.current_spec_revision !== "string" ||
    !product.current_spec_revision.trim() ||
    typeof product.is_demo !== "boolean"
  )
    return null;
  const row = await singleRow(entities.SpecRevision, {
    product_id: product.product_id,
    revision: product.current_spec_revision,
    is_demo: product.is_demo,
  });
  return hasSignedEvidence(row, day) ? row : null;
}
