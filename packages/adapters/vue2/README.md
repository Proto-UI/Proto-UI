# @proto.ui/adapter-vue2

Translates Proto UI prototypes into Vue 2.6 component options for the official Vue 2 Web Adapter profile (`>=2.6.0 <2.7`).

## Install

<!-- proto-ui-release-status:start -->

> **Unpublished release preparation:** `0.4.0-alpha.0` has not been published. The command below is an example for use after publication; it is not currently an installable version.

<!-- proto-ui-release-status:end -->

```bash
npm install @proto.ui/adapter-vue2@0.4.0-alpha.0
```

## Usage

Inject the Vue 2 runtime and adapt a Proto UI prototype:

```ts
import Vue from 'vue';
import { createVue2Adapter } from '@proto.ui/adapter-vue2';

const adapt = createVue2Adapter(Vue);
const Component = adapt(prototype);
```

The Adapter uses Vue 2 Options API lifecycle hooks and `render(h)` and does not require Vue 2.7's Composition API. For Vue 3, use `@proto.ui/adapter-vue`.

### Lifecycle and theme behavior

- Repeatable `<KeepAlive>` deactivation/activation maps to view detach/reattach while retaining the logical instance; `beforeDestroy` performs terminal disposal and returns the disposal promise to Vue 2 error reporting.
- The default `colorScheme` reader observes root `class` / `data-theme` markers and system preference, releasing subscriptions on detach or terminal disposal.

## References

- `spec/adapters/A-VUE-2-0001.yaml`

## License

MIT
