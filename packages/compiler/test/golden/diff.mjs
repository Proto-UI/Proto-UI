/**
 * Minimal line diff for readable golden mismatches.
 *
 * The harness compares whole generated files, so the diff only has to say
 * which program, which target and which region changed. It trims the common
 * prefix and suffix, then runs an LCS over the remaining middle when that is
 * small enough; otherwise it reports the changed region boundaries instead of
 * spending seconds on a quadratic table for a file that is mostly different.
 */

const MAX_LCS_CELLS = 4_000_000;
const MAX_HUNK_LINES = 24;
const CONTEXT_LINES = 2;

/** @typedef {{ kind: 'equal' | 'add' | 'remove', text: string }} DiffLine */

/** @param {string} expected @param {string} actual @returns {DiffLine[]} */
export function diffLines(expected, actual) {
  const left = expected.split('\n');
  const right = actual.split('\n');
  let start = 0;
  while (start < left.length && start < right.length && left[start] === right[start]) start++;
  let end = 0;
  while (
    end < left.length - start &&
    end < right.length - start &&
    left[left.length - 1 - end] === right[right.length - 1 - end]
  ) {
    end++;
  }
  const midLeft = left.slice(start, left.length - end);
  const midRight = right.slice(start, right.length - end);
  /** @type {DiffLine[]} */
  const out = [];
  const push = (kind, text) => out.push({ kind, text });
  const context = (from, to) => {
    for (let i = from; i < to; i++) push('equal', left[i]);
  };
  context(Math.max(0, start - CONTEXT_LINES), start);
  if (midLeft.length * midRight.length <= MAX_LCS_CELLS) {
    for (const line of lcsDiff(midLeft, midRight)) push(line.kind, line.text);
  } else {
    for (const text of midLeft) push('remove', text);
    for (const text of midRight) push('add', text);
  }
  context(left.length - end, Math.min(left.length, left.length - end + CONTEXT_LINES));
  return out;
}

/** @param {string[]} left @param {string[]} right @returns {DiffLine[]} */
function lcsDiff(left, right) {
  const n = left.length;
  const m = right.length;
  const table = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i][j] =
        left[i] === right[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  /** @type {DiffLine[]} */
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (left[i] === right[j]) {
      out.push({ kind: 'equal', text: left[i] });
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      out.push({ kind: 'remove', text: left[i++] });
    } else {
      out.push({ kind: 'add', text: right[j++] });
    }
  }
  while (i < n) out.push({ kind: 'remove', text: left[i++] });
  while (j < m) out.push({ kind: 'add', text: right[j++] });
  return out;
}

/**
 * Render a readable, bounded report for one mismatching file.
 *
 * @param {string} label file label shown in the header
 * @param {string} expected baseline content
 * @param {string} actual freshly generated content
 * @param {number} [limit] maximum changed lines to print
 * @returns {string}
 */
export function formatDiff(label, expected, actual, limit = MAX_HUNK_LINES) {
  const lines = diffLines(expected, actual);
  const changed = lines.filter((line) => line.kind !== 'equal').length;
  const firstChange = lines.findIndex((line) => line.kind !== 'equal');
  const head = `${label}: ${changed} changed line(s), first difference at line ${
    firstChange < 0 ? 1 : lines.slice(0, firstChange).length + 1
  }`;
  if (changed === 0) return `${head}\n  (bytes differ only in trailing newline or encoding)`;
  const body = [];
  let printed = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.kind === 'equal') {
      const nearChange = lines
        .slice(Math.max(0, i - CONTEXT_LINES), i + CONTEXT_LINES + 1)
        .some((l) => l.kind !== 'equal');
      if (nearChange) body.push(`   ${line.text}`);
      continue;
    }
    if (printed >= limit) break;
    body.push(`${line.kind === 'add' ? '+' : '-'}  ${line.text}`);
    printed++;
  }
  const omitted = changed - printed;
  return [head, '  --- baseline', '  +++ generated', ...body.map((l) => `  ${l}`)]
    .concat(omitted > 0 ? [`  ... ${omitted} more changed line(s) omitted`] : [])
    .join('\n');
}
