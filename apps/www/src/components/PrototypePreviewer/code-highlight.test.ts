import { describe, expect, it } from 'vitest';
import { highlightCode } from './code-highlight';

describe('highlighted source copy bytes', () => {
  it.each(['text', 'json', 'css'] as const)(
    'preserves exact Unicode, special characters and CRLF for %s',
    async (lang) => {
      const raw = '{ "label": "中文<&>" }\r\n\t\r\n';
      const host = document.createElement('div');
      host.innerHTML = await highlightCode(raw, lang);
      expect(host.querySelector('code')?.dataset.rawCode).toBe(raw);
    }
  );

  it.each(['text', 'tsx', 'typescript'] as const)(
    'preserves dollar replacement patterns verbatim without attribute breakout for %s',
    async (lang) => {
      const raw = [
        'const price = "$1,200.00";',
        'const sale = "$129.99";',
        'const plan = "$12/month";',
        "const patterns = '$$ $& $` $' $0 $99';",
      ].join('\n');
      const html = await highlightCode(raw, lang);
      const host = document.createElement('div');
      host.innerHTML = html;
      const code = host.querySelector('code');
      expect(code?.dataset.rawCode).toBe(raw);
      // Ensure `$&`, `$`` and `$'` never broke out of the `data-raw-code` attribute
      expect(host.querySelectorAll('pre')).toHaveLength(1);
      expect(host.querySelectorAll('code')).toHaveLength(1);
    }
  );
});
