import fs from "node:fs";
import path from "node:path";
import {
  countVisits,
  fail,
  getBase,
  getChangedFiles,
  getUncommitted,
  load,
  loadConfig,
  matchesPattern,
} from "./shared.mjs";

// Finds a line like "RISK: low" in the spec and returns "low".
const readField = (text, name) => {
  // trim also removes the invisible mark (BOM) some Windows editors add.
  const lines = text.trim().split("\n");
  const line = lines.find((l) => l.startsWith(`${name}:`));
  if (!line) fail(`the spec has no ${name}`);
  return line.replace(`${name}:`, "").trim();
};

// Stops the program if there are changes without commit: reviewers would not
// see them.
const checkAllCommitted = () => {
  const changes = getUncommitted();
  if (changes.length > 0) fail(`commit these first:\n${changes.join("\n")}`);
};

// Returns the reviewers whose paths match some changed file.
const getReviewersByFiles = (reviewers, files) => {
  return Object.keys(reviewers).filter((name) => {
    const paths = reviewers[name].paths || [];
    return files.some((file) => {
      return paths.some((pattern) => matchesPattern(file, pattern));
    });
  });
};

// Returns the reviewers of the previous round. In the first round, none.
const getPreviousReviewers = (dir, round) => {
  const file = path.join(dir, `reviewers-${round - 1}.json`);
  if (!fs.existsSync(file)) return [];
  return Object.keys(JSON.parse(fs.readFileSync(file, "utf8")));
};

// The model can be one for everything, or one for each risk.
const getModel = (reviewer, risk) => {
  const { model } = reviewer;
  if (typeof model === "string") return model;
  if (!model[risk]) fail(`there is no model for risk "${risk}"`);
  return model[risk];
};

const [issue] = process.argv.slice(2);
const { dir, job } = load(issue);
if (job.phase !== "review") fail("the job must be in phase review");

const config = loadConfig();
const spec = fs.readFileSync(path.join(dir, `spec-${job.approvedSpec}.md`), "utf8");
const risk = readField(spec, "RISK");
checkAllCommitted();
const files = getChangedFiles(getBase(job));
const round = countVisits(job, "review");

// REVIEWERS can be empty, so the empty names are removed.
const specReviewers = readField(spec, "REVIEWERS")
  .split(",")
  .map((name) => name.trim())
  .filter((name) => name !== "");

// A Set removes the repeated names.
const names = new Set([
  "code",
  ...specReviewers,
  ...getReviewersByFiles(config.reviewers, files),
  ...getPreviousReviewers(dir, round),
]);

const selected = {};
for (const name of names) {
  const reviewer = config.reviewers[name];
  if (!reviewer) fail(`reviewer "${name}" is not in config.json`);
  selected[name] = getModel(reviewer, risk);
}

const text = JSON.stringify(selected, null, 2);
fs.writeFileSync(path.join(dir, `reviewers-${round}.json`), text + "\n");
console.log(text);
