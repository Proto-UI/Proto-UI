import {
  asAccessible,
  defineAsHook,
  definePrototype,
  text,
  type AsHook,
} from '@proto.ui/core/authoring';
import { PROGRESS_CONTEXT, PROGRESS_FAMILY } from './shared';
import type { ProgressRootHookResult } from './types';

function isFiniteNumber(value: number): boolean {
  return value - value === 0;
}

function finiteOr(value: number, fallback: number): number {
  return isFiniteNumber(value) ? value : fallback;
}

function clampValue(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function computePercentage(value: number, min: number, max: number): number {
  if (max === min) return 0;
  const span = max - min;
  // Finite endpoints can still overflow their difference. Scale both axes only
  // in that case, preserving the ordinary/subnormal path and finite State values.
  if (!isFiniteNumber(span)) {
    return clampValue(((value / 2 - min / 2) / (max / 2 - min / 2)) * 100, 0, 100);
  }
  return clampValue(((value - min) / span) * 100, 0, 100);
}

export const asProgressRoot: AsHook<ProgressRootHookResult> = defineAsHook<ProgressRootHookResult>({
  name: 'as-progress-root',
  setup(def) {
    def.anatomy.claim(PROGRESS_FAMILY, { role: 'root' });
    const props = def.props.define({
      value: { type: 'number', optional: true },
      min: { type: 'number', default: 0, empty: 'fallback' },
      max: { type: 'number', default: 100, empty: 'fallback' },
      ariaLabel: { type: 'string', default: '', empty: 'fallback' },
      valueText: { type: 'string', default: '', empty: 'fallback' },
      indeterminate: { type: 'boolean', default: false, empty: 'fallback' },
    });

    const valueMin = def.derive<number>('valueMin', (read) => finiteOr(read.get(props.min), 0));
    const valueMax = def.derive<number>('valueMax', (read) => {
      const lower = read.get(valueMin);
      const rawMax = finiteOr(read.get(props.max), 100);
      return rawMax >= lower ? rawMax : lower;
    });
    const resolvedValue = def.derive<number>('resolvedValue', (read) => {
      const lower = read.get(valueMin);
      const upper = read.get(valueMax);
      const raw = read.get(props.value);
      const candidate = raw.kind === 'present' ? finiteOr(raw.value, lower) : lower;
      return clampValue(candidate, lower, upper);
    });
    const resolvedIndeterminate = def.derive<boolean>(
      'resolvedIndeterminate',
      (read) => read.get(props.indeterminate) || read.get(props.value).kind === 'omitted'
    );
    const resolvedPercentage = def.derive<number>('resolvedPercentage', (read) =>
      read.get(resolvedIndeterminate)
        ? 0
        : computePercentage(read.get(resolvedValue), read.get(valueMin), read.get(valueMax))
    );
    const resolvedStatus = def.derive<string>('resolvedStatus', (read) => {
      if (read.get(resolvedIndeterminate)) return 'indeterminate';
      return read.get(resolvedValue) >= read.get(valueMax) ? 'complete' : 'loading';
    });

    const value = def.state.define<number>('value', {
      initialize: (read) => read.get(resolvedValue),
    });
    const percentage = def.state.define<number>('percentage', {
      initialize: (read) => read.get(resolvedPercentage),
      constraints: { min: 0, max: 100 },
    });
    const indeterminate = def.state.define<boolean>('indeterminate', {
      initialize: (read) => read.get(resolvedIndeterminate),
    });
    const status = def.state.define<string>('status', {
      initialize: (read) => read.get(resolvedStatus),
    });

    const sync = def.action('sync', (run) => {
      run.set(value, run.get(resolvedValue));
      run.set(percentage, run.get(resolvedPercentage));
      run.set(indeterminate, run.get(resolvedIndeterminate));
      run.set(status, run.get(resolvedStatus));
    });
    def.observe([props.value, props.min, props.max, props.indeterminate], sync);
    def.lifecycle.onCreated(sync);

    const valueNow = def.derive<number>('valueNow', (read) =>
      read.get(indeterminate) ? NaN : read.get(value)
    );
    const valueText = def.derive<string>('valueText', (read) => {
      const authored = read.get(props.valueText);
      if (authored !== '') return authored;
      return read.get(indeterminate) ? '' : text.fromNumber(read.get(value));
    });

    const a11y = asAccessible();
    a11y.role('progressbar');
    a11y.name(props.ariaLabel);
    a11y.state('valueMin', valueMin);
    a11y.state('valueMax', valueMax);
    a11y.state('valueNow', valueNow);
    a11y.state('valueText', valueText);
    a11y.relation('labelledBy', {
      target: { kind: 'part', family: PROGRESS_FAMILY, role: 'label', key: 'label' },
    });

    def.context.provide(PROGRESS_CONTEXT, (read) => ({
      value: read.get(value),
      percentage: read.get(percentage),
      indeterminate: read.get(indeterminate),
      status: read.get(status),
      valueText: read.get(valueText),
    }));

    def.expose.state('value', value);
    def.expose.state('percentage', percentage);
    def.expose.state('indeterminate', indeterminate);
    def.expose.state('status', status);

    return { value, percentage, indeterminate, status, valueText };
  },
});

const progressRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-progress-root',
  setup() {
    asProgressRoot();
    return (r) => r.slot();
  },
});

export default progressRoot;
