import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  countVisits,
  fail,
  getBase,
  getChangedFiles,
  getUncommitted,
  load,
  matchesPattern,
  runGit,
} from "./shared.mjs";

// Reads a JSON file as it is in a branch. If it is not there, returns {}.
const readJsonFrom = (branch, file) => {
  const found = runGit(["ls-tree", "--name-only", branch, file]);
  if (found.length === 0) return {};
  const lines = runGit(["show", `${branch}:${file}`]);
  return JSON.parse(lines.join("\n"));
};

// Everything must be in a commit. If not, we would test something else.
const checkCommits = () => {
  const changes = getUncommitted();
  return { name: "commits", ok: changes.length === 0, detail: changes.join("\n") };
};

// The branch cannot change the files in protectedPaths.
const checkProtectedPaths = (base, protectedPaths) => {
  const files = getChangedFiles(base).filter((file) => {
    return protectedPaths.some((pattern) => matchesPattern(file, pattern));
  });
  return { name: "protected paths", ok: files.length === 0, detail: files.join("\n") };
};

// The branch cannot change the scripts of package.json. If not, the builder
// could make "npm test" do nothing. Other changes there are fine.
const checkScripts = (base) => {
  const before = readJsonFrom(base, "package.json").scripts || {};
  const after = readJsonFrom("HEAD", "package.json").scripts || {};

  const names = Object.keys({ ...before, ...after });
  const changed = names.filter((name) => before[name] !== after[name]);
  return { name: "package.json scripts", ok: changed.length === 0, detail: changed.join("\n") };
};

// Runs a command of the project, like "npm test". It passes if it exits with 0.
const checkCommand = (name, command) => {
  const result = spawnSync(command, {
    shell: true,
    encoding: "utf8",
    maxBuffer: 50 * 1024 * 1024,
  });
  const output = `${result.stdout}\n${result.stderr}`.trim();
  // The errors are usually at the end, so the last 40 lines are enough.
  const detail = output.split("\n").slice(-40).join("\n");
  return { name, ok: result.status === 0, detail };
};

const [issue] = process.argv.slice(2);
const { dir, job } = load(issue);
if (job.phase !== "gate") fail("the job must be in phase gate");

// The config comes from the base branch, not from this folder.
// This way the builder cannot change the rules that judge its work.
const base = getBase(job);
const { commands, protectedPaths } = readJsonFrom(base, "engine/config.json");
if (!commands?.test) fail(`the config in ${base} needs a test command`);
if (!protectedPaths) fail(`the config in ${base} needs protectedPaths`);

const checks = [
  checkCommits(),
  checkProtectedPaths(base, protectedPaths),
  checkScripts(base),
];
for (const [name, command] of Object.entries(commands)) {
  // install already ran when the worktree was created.
  if (name !== "install") checks.push(checkCommand(name, command));
}

const failed = checks.filter((check) => !check.ok);
let verdict = "VERDICT: PASS";
if (failed.length > 0) verdict = "VERDICT: FAIL";

const sections = failed.map((c) => `# ${c.name}\n\n${c.detail}`);
const report = [verdict, ...sections].join("\n\n");
const visit = countVisits(job, "gate");
fs.writeFileSync(path.join(dir, `gate-${visit}.md`), report + "\n");

for (const check of failed) console.log(`failed: ${check.name}`);
console.log(verdict);
