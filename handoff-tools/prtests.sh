#!/bin/bash
# prtests.sh WORKTREE: the compiler tests of PR CI and the coverage list
cd "$1" || exit 1
export PATH=/opt/node24/bin:$PATH NODE_PATH=/opt/node22/lib/node_modules PUI_CHROMIUM_EXECUTABLE=/opt/pw-browsers/chromium
L=/tmp/prtests-$(basename $1).log
node scripts/ci/compiler-pr-tests.mjs > $L 2>&1
node --test --test-reporter=spec packages/compiler/test/official-native-coverage.node-test.mjs >> $L 2>&1
grep -aE "^ℹ (tests|pass|fail)|✖" $L | sort | uniq -c | cut -c1-220
