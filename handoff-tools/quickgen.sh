#!/bin/bash
cd "$1" || exit 1
npm run -s styles:preset:generate || echo PRESET-FAILED
(cd apps/www && corepack pnpm@10.32.1 run generate:proto-ui-style) || echo SITE-TOKENS-FAILED
(cd apps/www && node ./scripts/generate-compiled-components.mjs) || echo COMPONENTS-FAILED
(cd apps/www && node ./scripts/generate-compiled-framework-hosts.mjs) || echo HOSTS-FAILED
node packages/compiler/test/golden/capture.mjs --update || echo GOLDEN-FAILED
node --import tsx scripts/gpui/generate-style-fixture.mts || echo GPUI-FIXTURE-FAILED
echo QUICKGEN-DONE
