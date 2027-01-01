S=/tmp/claude-0/s/151399713551/scratchpad; cd $1; W=$(basename $1)
node scripts/build/sync-public-manifests.mjs | tail -1
npx tsc -p tsconfig.packages.json --noEmit 2>/dev/null | head; npx tsc -p tsconfig.workspace.json --noEmit 2>/dev/null | head
bash $S/quickgen.sh . > /tmp/qg-$W.log 2>&1; grep -E "FAILED|DONE" /tmp/qg-$W.log
npx tsc -p tsconfig.workspace.json --noEmit 2>/dev/null | head; (cd apps/www; npx astro check 2>&1 | grep -E "error|^- " | tail -8)
bash $S/prepush.sh .; bash $S/cov.sh .
node --test --test-reporter=tap scripts/ci/test/*.test.mjs 2>&1 | grep -E "^# (pass|fail)|^not ok"
corepack pnpm@10.32.1 -s test:public-docs 2>&1 | grep -E "^ℹ (pass|fail)|^ *✖"; node scripts/docs/check-internal-docs.mjs | tail -1
npx vitest run packages/prototypes packages/spec packages/cli scripts --maxWorkers=2 --minWorkers=1 --testTimeout=60000 > /tmp/f7-$W.log 2>&1; grep -vi readiness /tmp/f7-$W.log | grep -E "FAIL|Tests " | sort -u | cut -c1-230 | head -30
git status --short | head -60
echo F7-DONE
