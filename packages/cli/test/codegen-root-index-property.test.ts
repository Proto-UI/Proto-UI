import { describe, expect, it } from 'vitest';
import { renderRootIndex } from '../src/services/codegen';

const hosts = ['react', 'vue', 'vue2', 'wc'] as const;

function subsets<T>(items: readonly T[]): T[][] {
  if (items.length === 0) return [[]];
  const [first, ...rest] = items;
  return [...subsets(rest), ...subsets(rest).map((subset) => [first!, ...subset])];
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, index) =>
    permutations([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [item, ...rest])
  );
}

describe('root index host admission', () => {
  it('renders every supported host subset deterministically across key order', () => {
    for (const subset of subsets(hosts)) {
      const expected = renderRootIndex(Object.fromEntries(subset.map((host) => [host, ['base-image']])));
      for (const order of permutations(subset)) {
        const actual = renderRootIndex(Object.fromEntries(order.map((host) => [host, ['base-image']])));
        expect(actual).toBe(expected);
        expect(actual).not.toContain('undefined');
      }
    }
  });

  it.each(['gpui', 'unknown', '', 'React'] as const)(
    'fails fast for unsupported host %j before returning broken exports',
    (host) => {
      for (const supported of hosts) {
        expect(() =>
          renderRootIndex({ [supported]: ['base-image'], [host]: ['base-image'] })
        ).toThrow(/unsupported host/);
      }
    }
  );
});
