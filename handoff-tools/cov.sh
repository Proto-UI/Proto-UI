export PATH=/opt/node24/bin:$PATH NODE_PATH=/opt/node22/lib/node_modules
cd $1; [ -n "$2" ] && npm run -s build:packages > /tmp/bp-$(basename $1).log 2>&1
L=/tmp/cov-$(basename $1).log
node --test --test-isolation=none --test-reporter=tap packages/compiler/test/official-native-coverage.node-test.mjs > $L 2>&1
echo "== $1"; grep -E "^# (pass|fail)|^ *not ok|SIGKILL" $L; grep -E "^ +[+-] +'|^ +[+-] +[0-9]|!==" $L | head -40
