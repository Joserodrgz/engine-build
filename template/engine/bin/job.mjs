import fs from "node:fs";
import path from "node:path";

const JOBS_DIR = path.join(process.cwd(), "engine", "jobs");
const CONFIG_FILE = path.join(process.cwd(), "engine", "config.json");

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

// The report each move needs, and how its first line must be.
// Moves that are not here need no report.
const REQUIRED_REPORTS = {
  "intake -> spec": { name: "intake", firstLine: "DECISION: accept" },
  "intake -> needs-info": { name: "intake", firstLine: "DECISION: needs-info" },
  "intake -> rejected": { name: "intake", firstLine: "DECISION: reject" },
  "needs-info -> intake": { name: "answer" },
  "spec -> awaiting-approval": { name: "spec" },
  "awaiting-approval -> spec": { name: "spec-feedback" },
  "build -> gate": { name: "build", firstLine: "STATUS: DONE" },
  "build -> spec": { name: "build", firstLine: "STATUS: BLOCKED" },
  "gate -> review": { name: "gate", firstLine: "VERDICT: PASS" },
  "gate -> build": { name: "gate", firstLine: "VERDICT: FAIL" },
  "review -> pr-ready": { name: "review", firstLine: "VERDICT: PASS" },
  "review -> build": { name: "review", firstLine: "VERDICT: CHANGES" },
};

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

// Counts how many times a job has entered a phase.
const countVisits = (job, phase) => {
  return job.history.filter((move) => move.to === phase).length;
};

// Stops the program if the report needed for this move is missing or wrong.
const checkReport = (dir, job, nextPhase) => {
  const required = REQUIRED_REPORTS[`${job.phase} -> ${nextPhase}`];
  if (!required) return;

  // The second time in build needs build-2.md, so an old report never counts.
  const visit = countVisits(job, job.phase);
  const fileName = `${required.name}-${visit}.md`;
  const file = path.join(dir, fileName);
  if (!fs.existsSync(file)) fail(`${fileName} is missing`);

  const text = fs.readFileSync(file, "utf8").trim();
  if (!text) fail(`${fileName} is empty`);

  const firstLine = text.split("\n")[0].trim();
  const isWrong = required.firstLine && firstLine !== required.firstLine;
  if (isWrong) fail(`${fileName} must start with "${required.firstLine}"`);
};

// Reads the settings of the project.
const loadConfig = () => {
  if (!fs.existsSync(CONFIG_FILE)) fail("engine/config.json is missing");
  return JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
};

// Counts how many times a job has gone from one phase to another.
// It starts again from zero each time the job leaves one of the reset phases.
const countMoves = (job, from, to, resetPhases) => {
  const lastReset = job.history.findLastIndex((move) => {
    return resetPhases.includes(move.from);
  });
  const recentMoves = job.history.slice(lastReset + 1);
  return recentMoves.filter((m) => m.from === from && m.to === to).length;
};

// Stops the program if the builder has no attempts left.
const checkLimits = (job, nextPhase) => {
  if (nextPhase !== "build") return;
  const { limits } = loadConfig();

  if (job.phase === "gate") {
    const resetPhases = ["awaiting-approval", "review", "needs-human"];
    const fixes = countMoves(job, "gate", "build", resetPhases);
    if (fixes >= limits.gateFixes) fail("no gate fixes left, use needs-human");
  }

  if (job.phase === "review") {
    const resetPhases = ["awaiting-approval", "needs-human"];
    const fixes = countMoves(job, "review", "build", resetPhases);
    // The current round also counts: with 2 rounds, only 1 fix is possible.
    const rounds = fixes + 1;
    if (rounds >= limits.reviewRounds) fail("no review rounds left, use needs-human");
  }
};

// Moves a job to another phase, only if the table allows it.
const advance = (issue, nextPhase, reason) => {
  const { dir, job } = load(issue);
  const currentPhase = job.phase;

  const isAllowed = getNextPhases(job).includes(nextPhase);
  if (!isAllowed) fail(`cannot go from ${currentPhase} to ${nextPhase}`);

  const needsReason = ["needs-human", "cancelled"].includes(nextPhase);
  if (needsReason && !reason) fail(`${nextPhase} needs a reason`);

  checkReport(dir, job, nextPhase);
  checkLimits(job, nextPhase);

  // Going from approval to build means Jose approved the current spec.
  if (currentPhase === "awaiting-approval" && nextPhase === "build") {
    job.approvedSpec = countVisits(job, "spec");
  }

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
