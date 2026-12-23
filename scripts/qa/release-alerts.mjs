import { appendFileSync } from "node:fs";
import { stages } from "./release-evidence.mjs";

// Emit only fixed messages. Paths, fixture content and subprocess output are
// deliberately excluded from job annotations and the summary.
export function failureAlerts(report) {
  const alerts = [];
  if (report.cleanedUp !== true)
    alerts.push(
      "Cleanup unconfirmed. Check the temporary cluster and remove the isolated runner before retrying.",
    );
  const failed = report.steps?.find((step) => step.status === "failed")?.name;
  const stage = stages.includes(failed) ? failed : null;
  if (stage) {
    const advice = {
      "legacy quarantine and rollback":
        "Preserve both source files and compare their manifests before retrying.",
      "reviewed catalogue and recovery":
        "Keep publication closed. Verify both restored states and the decision log.",
      "field, warehouse, pilot, expansion and restore":
        "Keep the rehearsal isolated. Verify records, media and permissions after recovery.",
      "local private object storage": "Check the private bucket simulation and media checksums.",
    };
    alerts.push(
      "Failed " +
        stage +
        ". " +
        (advice[stage] ?? "Keep the previous build in place and rerun the clean candidate."),
    );
  } else if (report.status !== "passed")
    alerts.push("Release evidence incomplete. Keep the previous build in place.");
  return alerts;
}

export function notifyFailure(alerts) {
  if (process.env.GITHUB_ACTIONS !== "true" || !alerts.length) return;
  for (const alert of alerts) console.error("::error title=Lotwise release blocked::" + alert);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      "## Release blocked\n\n" + alerts.map((a) => "- " + a).join("\n") + "\n",
    );
}
