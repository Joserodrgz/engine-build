import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const JOBS_DIR = path.join(process.cwd(), "engine", "jobs");
const CONFIG_FILE = path.join(process.cwd(), "engine", "config.json");

// Shows an error and stops the program.
export const fail = (message) => {
  console.error(`engine: ${message}`);
  process.exit(1);
};

// Stops the program if the issue is not a number like 12.
export const checkIssue = (issue) => {
  const isNumber = /^[1-9]\d*$/.test(issue);
  if (!isNumber) fail("the issue must be a number");
};

// Returns the folder name of the job, like "12-add-done-field".
// If there is no job for that issue, it returns undefined.
export const findJobFolder = (issue) => {
  fs.mkdirSync(JOBS_DIR, { recursive: true });
  const folders = fs.readdirSync(JOBS_DIR);
  return folders.find((folder) => folder.startsWith(`${issue}-`));
};

// Reads the job of an issue. Also returns its folder, needed to save it later.
export const load = (issue) => {
  checkIssue(issue);
  const folder = findJobFolder(issue);
  if (!folder) fail(`issue ${issue} has no job`);

  const dir = path.join(JOBS_DIR, folder);
  const text = fs.readFileSync(path.join(dir, "job.json"), "utf8");
  return { dir, job: JSON.parse(text) };
};

// Reads the settings of the project.
export const loadConfig = () => {
  if (!fs.existsSync(CONFIG_FILE)) fail("engine/config.json is missing");
  return JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
};

// Counts how many times a job has entered a phase.
export const countVisits = (job, phase) => {
  return job.history.filter((move) => move.to === phase).length;
};

// Reads a report. Stops the program if it is missing or empty.
export const readReport = (dir, fileName) => {
  const file = path.join(dir, fileName);
  if (!fs.existsSync(file)) fail(`${fileName} is missing`);

  const text = fs.readFileSync(file, "utf8").trim();
  if (!text) fail(`${fileName} is empty`);

  const firstLine = text.split("\n")[0].trim();
  return { text, firstLine };
};

// Runs a git command and returns the lines it prints.
export const runGit = (args) => {
  // Without quotePath=false, git writes names with accents in a strange way.
  const allArgs = ["-c", "core.quotePath=false", ...args];
  const output = execFileSync("git", allArgs, { encoding: "utf8" });
  return output.split("\n").filter((line) => line !== "");
};

// Returns the changes without commit. The reports in engine/jobs do not count.
export const getUncommitted = () => {
  return runGit(["status", "--porcelain", "--", ".", ":(exclude)engine/jobs"]);
};

// Returns the branch the job started from, like "origin/develop".
// It comes from job.json, because the builder could change the config.
export const getBase = (job) => {
  const base = `origin/${job.baseBranch}`;
  const found = runGit(["branch", "--remotes", "--list", base]);
  if (found.length === 0) fail(`${base} does not exist, try git fetch`);
  return base;
};

// Says if a file matches a pattern like ".claude/**", also if it is hidden.
export const matchesPattern = (file, pattern) => {
  // matchesGlob skips the names that start with a dot, so we change that dot.
  const showHidden = (text) => text.replace(/(^|\/)\./g, "$1_dot_");
  return path.posix.matchesGlob(showHidden(file), showHidden(pattern));
};

// Returns the files changed by this branch, like ["src/auth/login.jsx"].
export const getChangedFiles = (base) => {
  // Without --no-renames, a moved file only shows its new name.
  return runGit(["diff", "--name-only", "--no-renames", `${base}...HEAD`]);
};
