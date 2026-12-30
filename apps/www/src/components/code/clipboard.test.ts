import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeClipboard } from './clipboard';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});
describe('Clipboard platform effect', () => {
  it('retains current focus and exact selection through the fallback field', async () => {
    document.body.innerHTML = '<input value="abcdef">';
    const input = document.querySelector('input')!;
    input.focus();
    input.setSelectionRange(1, 4);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(Error('denied')) },
    });
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: vi.fn(() => true),
    });
    await writeClipboard(document, 'a\n<&');
    expect(document.execCommand).toHaveBeenCalledWith('copy');
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([1, 4]);
    expect(document.querySelector('textarea')).toBeNull();
  });
  it('does not report success when both Clipboard and the fallback field fail', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(Error('denied')) },
    });
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: vi.fn(() => false),
    });
    await expect(writeClipboard(document, 'a')).rejects.toThrow('denied');
    expect(document.querySelector('textarea')).toBeNull();
  });
});
