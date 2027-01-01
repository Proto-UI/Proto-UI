import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { THEME } from '../../../packages/prototypes/liquid-glass/src/theme';

const read = (path: string) => readFileSync(new URL(path, import.meta.url));
const sha256 = (path: string) => createHash('sha256').update(read(path)).digest('hex');

describe('fonts of the libraries', () => {
  it('uses the system font on Apple devices and Inter before any other system font', () => {
    for (const scheme of [THEME.light, THEME.dark]) {
      for (const stack of [scheme['font-sans'], scheme['font-heading']]) {
        const names = stack.split(',').map((name) => name.trim().replaceAll('"', ''));
        expect(names.slice(0, 3)).toEqual(['-apple-system', 'BlinkMacSystemFont', 'Inter']);
      }
    }
  });

  it.each([
    ['inter', 'Inter-latin.woff2', 'Inter-latin-ext.woff2'],
    ['geist-mono', 'GeistMono-latin.woff2', 'GeistMono-latin-ext.woff2'],
    [
      'space-mono',
      'SpaceMono-400-latin.woff2',
      'SpaceMono-400-latin-ext.woff2',
      'SpaceMono-700-latin.woff2',
      'SpaceMono-700-latin-ext.woff2',
    ],
  ])('ships the recorded files of %s with their license', (name, ...files) => {
    const folder = `../src/styles/assets/font/${name}`;
    const record = read(`${folder}/README.md`).toString();
    for (const file of files) expect(record).toContain(sha256(`${folder}/${file}`));
    expect(read(`../public/fonts/${name}-OFL.txt`)).toEqual(read(`${folder}/OFL.txt`));
  });
});
