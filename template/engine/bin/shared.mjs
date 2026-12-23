import { execFileSync } from "node:child_process";

export const fail = (messages) => {
  console.error(`engine: ${messages}`);
  process.exit(1);
};

export const run = (command, args, cwd) => {
  return execFileSync(command, args, { cwd, encoding: "utf8" }).trim();
};