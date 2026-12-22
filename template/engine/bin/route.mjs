import fs from "node:fs";
import path from "node:path";
import {
  checkBranch,
  countVisits,
  fail,
  getBase,
  getChangedFiles,
  getSpecReviewers,
  getUncommitted,
  load,
  loadConfig,
  matchesPattern,
  readField,
  runGit,
} from "./shared.mjs";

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
checkBranch(dir);

const config = loadConfig();
const spec = fs.readFileSync(path.join(dir, `spec-${job.approvedSpec}.md`), "utf8");
const risk = readField(spec, "RISK");
checkAllCommitted();
const base = getBase(job);
const files = getChangedFiles(base);
const round = countVisits(job, "review");

// Reviewers have no terminal, so they read the changes from this file.
const diff = runGit(["diff", `${base}...HEAD`]).join("\n");
fs.writeFileSync(path.join(dir, `diff-${round}.diff`), diff + "\n");

// A Set removes the repeated names.
const names = new Set([
  "code",
  ...getSpecReviewers(spec),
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
