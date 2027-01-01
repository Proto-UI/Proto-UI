import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { collectProtoShadowStyleTokenUsage } from '../../../packages/cli/dist/services/prototype-style-tokens.js';
import { BRUTALIST_STYLE_TOKENS } from '../../../packages/cli/src/generated/brutalist-style-tokens.ts';
import { DRAFT_FAMILY_STYLE_TOKENS } from '../../../packages/cli/src/generated/draft-family-style-tokens.ts';
import { SHADCN_STYLE_TOKENS } from '../../../packages/cli/src/generated/shadcn-style-tokens.ts';
import { renderShadowStyleDelivery } from '../../../packages/cli/dist/services/shadow-style-delivery.js';

// Use the same compiler as the CLI, with one website-specific source union.
// A second generated stylesheet would repeat the global data-pui-style reset
// after existing Prototype declarations and could erase their ring/shadow state.
const roots = [
  new URL('../../../packages/prototypes/', import.meta.url),
  new URL('../src/prototypes/', import.meta.url),
];
const groups = await Promise.all(
  roots.map((root) => collectProtoShadowStyleTokenUsage(fileURLToPath(root)))
);
// Reading the source misses the states of some hooks. These lists come from running the prototypes.
const official = [
  SHADCN_STYLE_TOKENS,
  BRUTALIST_STYLE_TOKENS,
  ...Object.values(DRAFT_FAMILY_STYLE_TOKENS),
].flat();
// 只有完整 token 列表决定输出顺序。交付器会把两组用途分别转成集合。
const tokens = [...new Set([...official, ...groups.flatMap((group) => group.tokens)])].sort();
const delivery = renderShadowStyleDelivery(tokens, 'protoShadowStyleArtifact', {
  rootTokens: [...official, ...groups.flatMap((group) => group.rootTokens)],
  templateTokens: groups.flatMap((group) => group.templateTokens),
});
await Promise.all([
  fs.writeFile(
    new URL('../src/styles/proto-ui-tokens.generated.css', import.meta.url),
    delivery.documentCss,
    'utf8'
  ),
  fs.writeFile(
    new URL('../src/styles/proto-ui-shadow-style.generated.js', import.meta.url),
    delivery.shadowModule,
    'utf8'
  ),
  fs.writeFile(
    new URL('../src/styles/proto-ui-shadow-style.generated.d.ts', import.meta.url),
    delivery.shadowDeclaration,
    'utf8'
  ),
]);
console.log(
  `[website-prototypes] generated one style sheet and its Shadow companion from ${tokens.length} package + website tokens`
);
