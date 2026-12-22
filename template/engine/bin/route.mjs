import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { countVisits, fail, load, loadConfig } from "./shared.mjs";

// Finds a line like "RISK: low" in the spec and returns "low".
const readField = (text, name) => {
  // trim also removes the invisible mark (BOM) some Windows editors add.
  const lines = text.trim().split("\n");
  const line = lines.find((l) => l.startsWith(`${name}:`));
  if (!line) fail(`the spec has no ${name}`);
  return line.replace(`${name}:`, "").trim();
};

// Runs a git command and returns the lines it prints.
const runGit = (args) => {
  // Without quotePath=false, git writes names with accents in a strange way.
  const allArgs = ["-c", "core.quotePath=false", ...args];
  const output = execFileSync("git", allArgs, { encoding: "utf8" });
  return output.split("\n").filter((line) => line !== "");
};

// Stops the program if there are changes without commit: reviewers would not
// see them. The reports in engine/jobs do not count.
const checkAllCommitted = () => {
  const args = ["status", "--porcelain", "--", ".", ":(exclude)engine/jobs"];
  const changes = runGit(args);
  if (changes.length > 0) fail(`commit these first:\n${changes.join("\n")}`);
};

// Returns the files changed by this branch, like ["src/auth/login.jsx"].
const getChangedFiles = (baseBranch) => {
  const base = `origin/${baseBranch}`;
  const found = runGit(["branch", "--remotes", "--list", base]);
  if (found.length === 0) fail(`${base} does not exist, try git fetch`);

  return runGit(["diff", "--name-only", `${base}...HEAD`]);
};

// Returns the reviewers whose paths match some changed file.
const getReviewersByFiles = (reviewers, files) => {
  return Object.keys(reviewers).filter((name) => {
    const paths = reviewers[name].paths || [];
    return files.some((file) => {
      return paths.some((pattern) => path.posix.matchesGlob(file, pattern));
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
const files = getChangedFiles(config.baseBranch);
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
