import { hastToHtml } from 'shiki';
import { afterEach, expect, it, vi } from 'vitest';
import { highlightCode, parseHighlightLines } from '../PrototypePreviewer/code-highlight';
import { copyTextOf, setSource } from './code-client';
import { codeBlock } from './code-block.mjs';
import { highlightDeferred } from './load-highlight';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

const parse = (html: string) => {
  document.body.innerHTML = html;
  return document.body.firstElementChild as HTMLElement;
};
const block = async (code: string, options: Record<string, unknown> = {}, lang = 'typescript') =>
  parse(
    hastToHtml(
      codeBlock({
        files: [
          {
            pre: { type: 'raw', value: await highlightCode(code, lang as 'typescript') },
            lines: code.split('\n').length,
          },
        ],
        ...options,
      }) as never,
      { allowDangerousHtml: true } as never
    )
  );

it('copies the exact source', async () => {
  const source = 'const text = "<b>$1 $& 你好";\n\nconst next = 1;';
  expect(copyTextOf(await block(source))).toBe(source);
});

it('copies a command without its comments', async () => {
  const source = '# Once\nnpm install a#b\n\n# Then\nnpm test';
  expect(copyTextOf(await block(source, {}, 'bash'))).toBe('npm install a#b\nnpm test');
});

it('marks lines, given as text or as numbers', async () => {
  expect([...parseHighlightLines('1, 3-5, 8')]).toEqual([1, 3, 4, 5, 8]);
  expect([...parseHighlightLines([2, 4])]).toEqual([2, 4]);
  const html = parse(await highlightCode('a\nb\nc', 'typescript', '2'));
  expect(html.querySelector('[data-marked]')?.textContent).toBe('b');
});

it('folds only code that is clearly longer, also after another source takes its place', async () => {
  const lines = (count: number) => Array.from({ length: count }, (_, i) => `line${i}`).join('\n');
  expect((await block(lines(8), { visible: 6 })).querySelector('[data-folded]')).toBeNull();
  const long = await block(lines(9), { visible: 6 });
  expect(long.querySelector('[data-folded]')).not.toBeNull();
  expect(long.querySelector('[data-code-label]')?.textContent).toContain('9');
  setSource(long, await highlightCode(lines(3), 'typescript'));
  expect(long.querySelector('[data-folded]')).toBeNull();
  setSource(long, await highlightCode(lines(12), 'typescript'));
  expect(long.querySelector('[data-folded]')).not.toBeNull();
  expect(long.querySelector('[data-code-label]')?.textContent).toContain('12');
});

it('colours a hidden source in place, and keeps the text when the answer is another one', async () => {
  const plain = '<pre data-highlight-src="/source.json"><code>const a = 1;</code></pre>';
  const answer = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(Response.json(await highlightCode('const a = 1;', 'typescript')));
  let pre = parse(plain) as HTMLPreElement;
  await highlightDeferred(pre);
  expect(pre.isConnected).toBe(true);
  expect(pre.querySelector('.line span')).not.toBeNull();

  answer.mockResolvedValue(Response.json(await highlightCode('other', 'text')));
  pre = parse(plain.replace('/source', '/stale')) as HTMLPreElement;
  await highlightDeferred(pre);
  expect(pre.innerHTML).toBe('<code>const a = 1;</code>');
});
