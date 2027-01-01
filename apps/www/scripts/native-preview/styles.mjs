/** The site's style vocabulary and themes, as the native style pass reads them. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderTokenRule } from '../../../../packages/cli/src/services/proto-style-css/utilities.ts';
import { root } from './catalog.mjs';

/** `check:gpui-style-fixture` keeps this file equal to the themes of the libraries. */
export const nativeThemes = JSON.parse(
  readFileSync(join(root, 'native/gpui/fixtures/theme-tokens.json'), 'utf8')
).themes;

export function tokenRule(token) {
  const rule = renderTokenRule(token);
  if (!rule) return undefined;
  const declarations = rule.css.map((line) => {
    const at = line.indexOf(':');
    return [
      line.slice(0, at).trim(),
      line
        .slice(at + 1)
        .replace(/;\s*$/, '')
        .trim(),
    ];
  });
  return { declarations, variants: rule.variants, order: rule.priority };
}
