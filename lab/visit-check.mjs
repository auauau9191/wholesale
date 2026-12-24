// Use an ephemeral local clone only. No hosted person is credited with a test approval.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { newVisit } from "../src/field/model.js";
const root = "http://127.0.0.1:4264";
const login = async (pass, person) => {
  const first = await fetch(root + "/lab/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: root },
    body: JSON.stringify({ pass }),
  });
  assert.equal((await first.json()).person, person);
  const Cookie = first.headers.get("set-cookie").split(";")[0];
  return async (mode, path, data, status = 200, extra = {}) => {
    const headers = {
      Cookie,
      Origin: root,
      Authorization: "Bearer " + person + "." + mode,
      "Content-Type": "application/json",
    };
    const response = await fetch(root + "/api/" + path, {
      headers: { ...headers, ...extra },
      method: extra["x-part-sha"] ? "PUT" : data ? "POST" : "GET",
      body: data
        ? Buffer.isBuffer(data)
          ? data
          : JSON.stringify(data)
        : undefined,
    });
    if (response.status !== status)
      throw Error(
        path +
          " " +
          response.status +
          " " +
          (await response.text()).slice(0, 100),
      );
    return response;
  };
};
const submitter = await login(
  readFileSync(process.env.LAB_PASS, "utf8").trim(),
  "CHECK",
);
const reviewer = await login(
  readFileSync(process.env.LAB_PEER, "utf8").trim(),
  "YUSUF",
);
const { id, body } = newVisit();
Object.assign(body.company, {
  legal: "Rehearsal Ltd",
  registration: "CN-TEST-1081",
  site: "Fictional factory",
  categories: "Kitchen",
  consent: "Test",
});
Object.assign(body.products[0], {
  name: "Jug",
  category: "Kitchen",
  moq: "100",
  price: "USD 2",
  model: "T-1",
});
const bytes = Buffer.from("Synthetic registration " + id);
const f = {
  id: randomUUID(),
  bytes: bytes.length,
  digest: createHash("sha256").update(bytes).digest("hex"),
};
await submitter("ops", "files", f);
const file = "files/" + f.id + "/0";
await submitter("ops", file, bytes, 200, { "x-part-sha": f.digest });
await reviewer("ops", file, null, 404);
body.files.push({
  ...f,
  kind: "registration",
  name: "mock.pdf",
  product: null,
  revision: "",
});
await submitter("ops", "visits/" + id, {
  body,
  requestId: randomUUID(),
  version: 0,
  action: "submit",
});
for (const [account, status] of [
  [submitter, 403],
  [reviewer, 200],
]) {
  const read = await account("review", file);
  assert.deepEqual(Buffer.from(await read.arrayBuffer()), bytes);
  await account(
    "review",
    "visits/" + id,
    {
      action: "accept",
      requestId: randomUUID(),
      version: 1,
      receipts: [f.digest],
      supplierDecision: "new",
    },
    status,
  );
}
const final = (await (await submitter("ops", "visits")).json()).visits.find(
  (v) => v.id === id,
);
assert.equal(final.status, "accepted");
const expected = "VISIT-" + final.numbers[body.products[0].id];
assert.ok(
  (await (await submitter("ops", "warehouse")).text()).includes(expected),
);
console.log(
  "PASS file isolation, review, self-approval denial, warehouse practice spec",
  expected,
);
