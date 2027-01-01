# usage: prepush.sh WORKTREE — what pr-typecheck checks beyond types and compiler tests
export PATH=/opt/node24/bin:$PATH; cd $1; P="corepack pnpm@10.32.1 -s"
for c in coverage:matrices:check check:styles:preset check:styles:variant-order check:gpui-message-fixture check:gpui-style-fixture check:architecture-boundary check:prototype-catalog check:package-manifests; do $P $c > /tmp/pp.log 2>&1 && echo "ok $c" || { echo "FAIL $c"; grep -E "Error|stale|✖" /tmp/pp.log | head -3 | cut -c1-200; }; done
