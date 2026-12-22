import fs from "node:fs";
import path from "node:path";
import { countVisits, fail, load, readReport } from "./shared.mjs";

const VERDICTS = ["VERDICT: PASS", "VERDICT: CHANGES"];

const [issue] = process.argv.slice(2);
const { dir, job } = load(issue);
if (job.phase !== "review") fail("the job must be in phase review");

// route.mjs wrote this file with the reviewers of this round.
const round = countVisits(job, "review");
const { text } = readReport(dir, `reviewers-${round}.json`);
const names = Object.keys(JSON.parse(text));

const reports = names.map((name) => {
  const fileName = `review-${name}-${round}.md`;
  const report = readReport(dir, fileName);
  const isValid = VERDICTS.includes(report.firstLine);
  if (!isValid) fail(`${fileName} must start with ${VERDICTS.join(" or ")}`);

  // CHANGES needs a blocking finding, and a blocking finding needs CHANGES.
  const isBlocking = /^\W*Severity\W*blocking/im.test(report.text);
  const asksChanges = report.firstLine === "VERDICT: CHANGES";
  if (isBlocking !== asksChanges) fail(`${fileName}: verdict and findings disagree`);

  return { name, ...report };
});

// One reviewer asking for changes is enough to go back to the builder.
const hasChanges = reports.some((r) => r.firstLine === "VERDICT: CHANGES");
let verdict = "VERDICT: PASS";
if (hasChanges) verdict = "VERDICT: CHANGES";

const sections = reports.map((r) => `# ${r.name}\n\n${r.text}`);
const summary = [verdict, ...sections].join("\n\n");
fs.writeFileSync(path.join(dir, `review-${round}.md`), summary + "\n");

for (const report of reports) console.log(`${report.name}: ${report.firstLine}`);
console.log(`total: ${verdict}`);
