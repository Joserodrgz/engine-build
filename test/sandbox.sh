#!/usr/bin/env bash
# Creates a small project next to engine-build to try engine-room.
# Its "GitHub" is another local folder, so nothing leaves this computer.
# Run it from the root of engine-build. To start again, delete both folders.
set -e

SANDBOX=../engine-sandbox
ORIGIN=../engine-sandbox-origin.git

if [ -e "$SANDBOX" ] || [ -e "$ORIGIN" ]; then
  echo "delete $SANDBOX and $ORIGIN first"
  exit 1
fi

git init --quiet --bare "$ORIGIN"
git init --quiet -b develop "$SANDBOX"
cp -r template/. "$SANDBOX"
cd "$SANDBOX"
cp engine/config.example.json engine/config.json

mkdir src
echo 'export const sum = (a, b) => a + b;' > src/sum.mjs
cat > src/sum.test.mjs <<'TEST'
import assert from "node:assert";
import test from "node:test";
import { sum } from "./sum.mjs";

test("sums two numbers", () => assert.equal(sum(1, 2), 3));
TEST
cat > package.json <<'JSON'
{
  "name": "engine-sandbox",
  "private": true,
  "scripts": {
    "test": "node --test",
    "lint": "node --check src/sum.mjs"
  }
}
JSON
printf 'node_modules/\nengine/jobs/\n' > .gitignore

git add .
git commit --quiet -m "chore: sandbox project"
git remote add origin "$ORIGIN"
git push --quiet -u origin develop

# Job 1, ready for the gate.
git switch --quiet -c feature/1-demo
JOB=engine/bin/job.mjs
DIR=engine/jobs/1-demo
node $JOB init 1 demo
echo "DECISION: accept" > $DIR/intake-1.md
node $JOB advance 1 spec
cat > $DIR/spec-1.md <<'SPEC'
RISK: low
REVIEWERS: ux

## Acceptance criteria

- CA-1 [auto]: sum(1, 2) returns 3.
SPEC
node $JOB advance 1 awaiting-approval
node $JOB advance 1 build
printf 'STATUS: DONE\nCA-1: src/sum.test.mjs > sums two numbers\n' > $DIR/build-1.md
node $JOB advance 1 gate
echo "sandbox ready in $SANDBOX"
