import { compareStatement } from "../../pilot/reconcile.js";
// Only normalized, non-identifying exports via stdin. Never echo failed inputs.
try {
  if (process.argv.length !== 2 || process.stdin.isTTY) throw Error();
  let n = 0;
  const chunks = [];
  for await (const chunk of process.stdin) {
    n += chunk.length;
    if (n > 12 * 1024 * 1024) throw Error();
    chunks.push(chunk);
  }
  const result = compareStatement(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  console.log(JSON.stringify(result, null, 2));
  if (result.status !== "matched") process.exitCode = 1;
} catch {
  console.error("Invalid statement. Check the normalized fields, safe integer cents and size limits.");
  process.exitCode = 2;
}
