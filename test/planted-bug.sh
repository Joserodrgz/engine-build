#!/usr/bin/env bash
# Adds job 11 to the sandbox: its tests pass, but the code has a bug.
# The gate cannot see it, so the code reviewer must find it.
# Run it from the root of engine-build, after sandbox.sh.
set -e
cd ../engine-sandbox

git switch --quiet -c feature/11-average develop
JOB=engine/bin/job.mjs
DIR=engine/jobs/11-average
node $JOB init 11 average
echo "DECISION: accept" > $DIR/intake-1.md
node $JOB advance 11 spec
cat > $DIR/spec-1.md <<'SPEC'
RISK: low
REVIEWERS:

## Goal
There is an average(numbers) function next to sum.

## Acceptance criteria

- CA-1 [auto]: average([2, 4]) returns 3.
- CA-2 [auto]: average([]) returns 0.
SPEC
node $JOB advance 11 awaiting-approval
node $JOB advance 11 build

cat >> src/sum.mjs <<'CODE'
export const average = (numbers) => numbers.reduce(sum) / numbers.length;
CODE
sed -i 's/import { sum }/import { average, sum }/' src/sum.test.mjs
cat >> src/sum.test.mjs <<'CODE'
test("averages numbers", () => assert.equal(average([2, 4]), 3));
test("averages an empty list", () => assert.doesNotThrow(() => average));
CODE
git add src
git commit --quiet -m "added average function"

cat > $DIR/build-1.md <<'REPORT'
STATUS: DONE
CA-1: src/sum.test.mjs > averages numbers
CA-2: src/sum.test.mjs > averages an empty list
REPORT
node $JOB advance 11 gate
node engine/bin/gate.mjs 11
node $JOB advance 11 review
node engine/bin/route.mjs 11
