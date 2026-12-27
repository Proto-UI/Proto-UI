export const choiceType = `type Choice = { readonly kind: 'a' } | { readonly kind: 'b' }
  | { readonly kind: 'c' } | { readonly kind: 'r' } | { readonly kind: 'z' };`;
export const taggedSwitch = `(run, input: Choice): string => {
  run.set(log, '');
  switch (input.kind) {
    case 'a': run.set(log, run.get(log) + 'a');
    case 'b': run.set(log, run.get(log) + 'b'); break;
    default: run.set(log, run.get(log) + 'd');
    case 'c': run.set(log, run.get(log) + 'c'); break;
    case 'r': return 'early';
  }
  run.set(log, run.get(log) + '!');
  return run.get(log);
}`;
export const staticSwitch = `(run): string => {
  run.set(log, '');
  switch (SELECTED) {
    case 'a': run.set(log, run.get(log) + 'a'); break; run.set(log, 'unreachable');
    default: run.set(log, run.get(log) + 'd');
    case 'b': run.set(log, run.get(log) + 'b');
    case 'c': run.set(log, run.get(log) + 'c'); break;
  }
  run.set(log, run.get(log) + '!');
  return run.get(log);
}`;
export const noDefaultSwitch = `(run, input: Choice): string => {
  run.set(log, '');
  switch (input.kind) { case 'a': run.set(log, 'a'); break; }
  return run.get(log) + '!';
}`;
export const switchSource = (body, selected = '') => `
  import { definePrototype } from '@proto.ui/core/authoring';
  ${choiceType}
  const SELECTED = ${JSON.stringify(selected)};
  export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'switch-probe', setup(def) {
    const log = def.state.define<string>('log', { initialize: () => '' });
    const choose = def.action('choose', ${body});
    def.expose.action('choose', choose);
    def.expose.state('log', log);
    return view => view.get(log);
  } });`;
