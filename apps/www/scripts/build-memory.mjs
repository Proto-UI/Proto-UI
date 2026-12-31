// Astro builds the server and then the client in one process. The module graph of each takes about
// 2 GB here, so the one of the server has to be gone before the client builds.
import { teardown } from '@astrojs/compiler';
import tailwindcss from '@tailwindcss/vite';

/** Two owners outlive a build with a path to its graph. The WebAssembly compiler of Astro keeps the
 * callbacks that it was given; it starts again for the next page that it compiles. Vite keeps a
 * matcher for each `import.meta.glob` until the next build of that configuration starts.
 * @returns {import('vite').Plugin} */
export function releaseBuild() {
  return {
    name: 'proto-ui-release-build',
    apply: 'build',
    closeBundle() {
      teardown();
      const globs = this.environment.plugins.find(({ name }) => name === 'vite:import-glob');
      globs?.buildStart.call(this);
    },
  };
}

/** Tailwind keeps the plugin context of every build that it served, and both builds get the same
 * plugins. Each configuration takes its own Tailwind here, and a build drops it when it is done.
 * @returns {import('vite').Plugin[]} */
export function tailwind() {
  let current;
  const forward = (index, name) =>
    function (...args) {
      const hook = current[index][name];
      return (hook.handler ?? hook).apply(this, args);
    };
  const plugins = tailwindcss().map((plugin, index) =>
    Object.fromEntries(
      Object.entries(plugin).map(([name, value]) => {
        if (typeof value === 'function') return [name, forward(index, name)];
        return [name, value?.handler ? { ...value, handler: forward(index, name) } : value];
      })
    )
  );
  const configResolved = plugins[0].configResolved;
  plugins[0].configResolved = function (config) {
    current = tailwindcss();
    return configResolved.call(this, config);
  };
  plugins[0].closeBundle = () => {
    current = undefined;
  };
  return plugins;
}
