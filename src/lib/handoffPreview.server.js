import { calendarDate } from "./memberDates.js";

// Only paired, disposable loopback databases created by the QA harness qualify.
// Never accept a second URL, username or schema from a browser or a binding.
export function readerAddress(memberUrl) {
  const match = /^postgresql:\/\/postgres@127\.0\.0\.1:(\d{1,5})\/member_qa_([a-f0-9]{32})$/.exec(memberUrl);
  if (!match || !Number(match[1]) || Number(match[1]) > 65535) throw new Error("Unavailable");
  return "postgresql://lotwise_handoff_reader@127.0.0.1:" + match[1] + "/handoff_qa_" + match[2];
}

export async function readHandoff(memberUrl, connect) {
  const db = connect(readerAddress(memberUrl));
  try {
    const result = await db.query(
      "select id,supplier,name,category,revision,colour,signed,visit,moq,days,brisbane,sydney " +
        "from handoff.member_catalogue order by name,id",
    );
    return result.rows;
  } finally {
    await db.end();
  }
}

const validText = (value) => typeof value === "string" && value.trim() !== "" && value.length <= 240;
const optionalQuantity = (n) => n === null || (Number.isSafeInteger(n) && n > 0);

// Only map fields explicitly present in the reviewed projection. Even matching
// product or supplier codes cannot link a rehearsal item to a legacy order.
export function handoffCatalogue(rows, hubs, day) {
  const products = new Map();
  const suppliers = new Map();
  for (const row of rows) {
    if (
      ![row.id, row.supplier, row.name, row.category, row.revision, row.colour].every(validText) ||
      !/^P-[1-9]\d*$/.test(row.id) ||
      !/^S-[1-9]\d*$/.test(row.supplier) ||
      products.has(row.id) ||
      !calendarDate(row.signed) ||
      row.signed > day ||
      !calendarDate(row.visit) ||
      row.visit > day ||
      !optionalQuantity(row.moq) ||
      !optionalQuantity(row.days)
    )
      throw new Error("Invalid handoff");
    const availability = [];
    let samples = 0;
    for (const [hub, count] of [
      ["BNE", row.brisbane],
      ["SYD", row.sydney],
    ]) {
      if (!Number.isSafeInteger(count) || count < 0) throw new Error("Invalid stock");
      if (count && hubs.get(hub)?.is_active === true) {
        availability.push({ hub, colour: row.colour, count });
        samples += count;
      }
    }
    const previous = suppliers.get(row.supplier);
    if (!previous || previous.visit < row.visit) {
      suppliers.set(row.supplier, {
        code: row.supplier,
        type: "",
        visit: row.visit,
        filmed: null,
        checks: [],
      });
    }
    products.set(row.id, {
      id: row.id,
      name: row.name,
      supplier: row.supplier,
      category: row.category,
      code: row.category,
      revision: row.revision,
      type: "",
      visit: row.visit,
      moq: row.moq,
      days: row.days,
      colours: [row.colour],
      spec: { signed: row.signed },
      availability,
      samples,
    });
  }
  return { products: [...products.values()], suppliers: [...suppliers.values()] };
}
