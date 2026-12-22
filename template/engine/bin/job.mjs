import fs from "node:fs";
import path from "node:path";

const JOBS_DIR = path.join(process.cwd(), "engine", "jobs");

// From each phase, where a job can go next.
const TRANSITIONS = {
  intake: ["spec", "needs-info", "rejected"],
  "needs-info": ["intake"],
  spec: ["awaiting-approval"],
  "awaiting-approval": ["build", "spec"],
  build: ["gate", "spec", "needs-human"],
  gate: ["review", "build", "needs-human"],
  review: ["pr-ready", "build", "needs-human"],
  "pr-ready": ["merged", "needs-human"],
  "needs-human": [],
  merged: [],
  rejected: [],
  cancelled: [],
};

// A job in one of these phases is finished.
const FINAL_PHASES = ["merged", "rejected", "cancelled"];

const fail = (message) => {
  console.error(`job: ${message}`);
  process.exit(1);
};

// Stops the program if the issue is not a number like 12.
const checkIssue = (issue) => {
  const isNumber = /^[1-9]\d*$/.test(issue);
  if (!isNumber) fail("the issue must be a number");
};

// Stops the program if the slug is missing or is not like add-done-field.
const checkSlug = (slug = "") => {
  const isValid = /^[a-z0-9-]+$/.test(slug);
  if (!isValid) fail("the slug must be like add-done-field");
};

// Returns the folder name of the job, like "12-add-done-field".
// If there is no job for that issue, it returns undefined.
const findJobFolder = (issue) => {
  fs.mkdirSync(JOBS_DIR, { recursive: true });
  const folders = fs.readdirSync(JOBS_DIR);
  return folders.find((folder) => folder.startsWith(`${issue}-`));
};

// Writes to a temporary file first, so job.json is never left half written.
const save = (dir, job) => {
  const file = path.join(dir, "job.json");
  const tempFile = path.join(dir, "job.json.tmp");
  const text = JSON.stringify(job, null, 2);

  fs.writeFileSync(tempFile, text + "\n");
  fs.renameSync(tempFile, file);
};

// Creates the folder and the job.json of a new job.
const init = (issue, slug) => {
  checkIssue(issue);
  if (findJobFolder(issue)) fail(`issue ${issue} already has a job`);
  checkSlug(slug);

  const now = new Date().toISOString();
  const job = {
    issue: Number(issue),
    slug: slug,
    phase: "intake",
    history: [{ to: "intake", at: now }],
  };

  const dir = path.join(JOBS_DIR, `${issue}-${slug}`);
  fs.mkdirSync(dir);
  save(dir, job);
  console.log(`job ${issue} created in phase intake`);
};

// Reads the job of an issue. Also returns its folder, needed to save it later.
const load = (issue) => {
  checkIssue(issue);
  const folder = findJobFolder(issue);
  if (!folder) fail(`issue ${issue} has no job`);

  const dir = path.join(JOBS_DIR, folder);
  const text = fs.readFileSync(path.join(dir, "job.json"), "utf8");
  return { dir, job: JSON.parse(text) };
};

// Returns the phases a job can move to right now.
const getNextPhases = (job) => {
  if (FINAL_PHASES.includes(job.phase)) return [];
  // From needs-human, a job can only go back to where it was.
  if (job.phase === "needs-human") return [job.resumeTo, "cancelled"];
  return [...TRANSITIONS[job.phase], "cancelled"];
};

// Shows the current phase of a job and where it can go next.
const status = (issue) => {
  const { job } = load(issue);
  const nextPhases = getNextPhases(job).join(", ");

  console.log(`phase: ${job.phase}`);
  // Final phases, like merged, have no next phase.
  console.log(`next:  ${nextPhases || "none"}`);
};

// Moves a job to another phase, only if the table allows it.
const advance = (issue, nextPhase, reason) => {
  const { dir, job } = load(issue);
  const currentPhase = job.phase;

  const isAllowed = getNextPhases(job).includes(nextPhase);
  if (!isAllowed) fail(`cannot go from ${currentPhase} to ${nextPhase}`);

  const needsReason = ["needs-human", "cancelled"].includes(nextPhase);
  if (needsReason && !reason) fail(`${nextPhase} needs a reason`);

  // Remember where to come back. In any other phase it is not needed.
  job.resumeTo = null;
  if (nextPhase === "needs-human") job.resumeTo = currentPhase;
  job.phase = nextPhase;

  const now = new Date().toISOString();
  job.history.push({ from: currentPhase, to: nextPhase, at: now, reason });

  save(dir, job);
  console.log(`job ${issue}: ${currentPhase} -> ${nextPhase}`);
};

const [command, issue, value, reason] = process.argv.slice(2);

switch (command) {
  case "init":
    init(issue, value);
    break;
  case "status":
    status(issue);
    break;
  case "advance":
    advance(issue, value, reason);
    break;
  default:
    fail(
      "usage: job.mjs init <issue> <slug> | status <issue> | advance <issue> <phase> [reason]",
    );
}
