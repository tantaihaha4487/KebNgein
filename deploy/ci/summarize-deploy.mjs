// Split a deploy worker result into plain files, so a pipeline does not need a JSON plugin.
// Usage: node deploy/ci/summarize-deploy.mjs <environment> [deploy-result.json]
// Writes deploy-revision.txt, deploy-summary.txt and deploy-status.txt in the current directory.
import { readFileSync, writeFileSync } from "node:fs";

const environment = process.argv[2] || "staging";
const resultFile = process.argv[3] || "deploy-result.json";

let r = {};
try {
    r = JSON.parse(readFileSync(resultFile, "utf8"));
} catch {}

const short = (image) => (image || "").replace(/^.*@(sha256:.{12}).*$/, "$1");
const build = r.build ? `main #${r.build}` : "main";
const commit = (r.revision || "").slice(0, 7);
const summary = r.status === "success"
    ? `${build} ${commit} → ${short(r.image)} (was ${short(r.previous) || "none"})`
    : `${r.status || "error"}: ${r.message || "no result"}` +
        (r.rollback && r.rollback !== "not_needed" ? ` (rollback ${r.rollback})` : "");
const rollback = {
    succeeded: "; rolled back to the previous image",
    failed: "; ROLLBACK FAILED",
    unavailable: "; no previous image to restore",
}[r.rollback] || "";
const title = environment.charAt(0).toUpperCase() + environment.slice(1);

writeFileSync("deploy-revision.txt", r.revision || "");
writeFileSync("deploy-summary.txt", summary);
writeFileSync(
    "deploy-status.txt",
    r.status === "success" ? `Deployed to ${environment}` : `${title} deploy failed${rollback}`,
);
console.log(summary);
