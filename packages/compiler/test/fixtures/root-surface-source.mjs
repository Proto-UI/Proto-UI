export function capableSource(
  resolution,
  { setup = '', template = "r.el('section', { style: tw('template-only') }, ['real child'])" } = {}
) {
  return `
    import { asAccessible, asFocusable, asTrigger, definePrototype, tw } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'capable-root',
      rootSurface: {
        resolution: ${JSON.stringify(resolution)},
        layout: { kind: 'explicit', targets: {
          react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block',
          gpui: 'box', flutter: 'box'
        } }
      },
      setup(def) {
        const count = def.state.define<number>('count', { initialize: () => 0 });
        def.expose.state('count', count);
        const a11y = asAccessible();
        a11y.role('region');
        a11y.name('Owned surface');
        const focus = asFocusable();
        def.expose.method('focusSelf', focus.focusSelf);
        def.rule({ when: read => read.get(count) === 0, style: tw('root-rule w-[calc(var(--pui-count)*1px)]') });
        asTrigger();
        def.event.on('press.commit', def.action('press', run => { run.set(count, run.get(count) + 10); }));
        def.event.on('key.down', def.action('key', run => { run.set(count, run.get(count) + 1); }));
        ${setup}
        return r => ${template};
      }
    });`;
}
