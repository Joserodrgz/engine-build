import fs from "node:fs";
import { fail, run } from "./shared.mjs";
import path from "node:path";

const readInput = () => {
  const text = fs.readFileSync(0, "utf8");
  return JSON.parse(text);
};

/*
    isIssue("123") // true
    isIssue("1")   // true
    isIssue("0")   // false
    isIssue("012") // false
    isIssue("-5")  // false
    isIssue("abc") // false
*/
const isIssue = (name) => /^[1-9]\d*$/.test(name);

const getIssue = (number, root) => {
  const args = ["issue", "view", number, "--json", "number,title,labels"];

  /*
    gh issue view 123 --json number,title,labels
*/

  try {
    return JSON.parse(run("gh", args, root));
  } catch {
    fail(`cannot read issue ${number}`);
  }
};

const getSlug = (title) => {
  const slug = title
    .normalize("NFD") // NFD?
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-|-$/g, "");

  return slug || "issue";
};

const getBranch = (issue) => {
  const isBug = issue.labels.some((label) => label.name === "bug");
  let type = "feature";

  if (isBug) {
    type = "bugfix";
  }
  return `${type}/${issue.number}-${getSlug(issue.title)}`;
};

const createWorktree = (root, dir, branch, base) => {
  run("git", ["worktree", "add", "--no-track", "-b", branch, dir, base], root);
};

const createIssueWorkTree = (root, dir, number) => {
  const issue = getIssue(number, root);
  run("git", ["fetch", "origin"], root);

  createWorktree(root, dir, getBranch(issue), "origin/develop");
};

const { name, cwd } = readInput();
const root = path.resolve(run("git", ["rev-parse", "--show-toplevel"], cwd));
const dir = path.join(root, ".claude", "worktrees", name);

if (!fs.existsSync(dir)) {
  if (isIssue(name)) {
    createIssueWorkTree(root, dir, name);
  } else {
    createWorktree(root, dir, `worktree-${name}`, "HEAD");
  }
}

console.log(dir); // Claude Code reads this line to know where to open.
