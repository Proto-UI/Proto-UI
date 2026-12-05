# Native consumer scenarios still to migrate

This is the backlog of consumer scenarios the segment printers have not replayed yet. [The middle end](middle-end.md) states what the printers cover today.

The segment printers replace the implementation path proposed in [#2050](https://github.com/Proto-UI/Proto-UI/pull/2050), [#2051](https://github.com/Proto-UI/Proto-UI/pull/2051) and [#2052](https://github.com/Proto-UI/Proto-UI/pull/2052). The consumer scenarios below still require migration and verification. Preserve the earlier tests and fixtures as source-bound migration references:

| Host | Historical test | Historical consumer and loader |
| --- | --- | --- |
| Web Components | [web-components-target.node-test.mjs](https://github.com/Proto-UI/Proto-UI/blob/294913dd7783ea13072bafb590de5ec459b4e567/packages/compiler/test/web-components-target.node-test.mjs) | [app.ts.in and tabs-loader.ts.in](https://github.com/Proto-UI/Proto-UI/tree/294913dd7783ea13072bafb590de5ec459b4e567/packages/compiler/test/consumers/web-components) |
| Vue 3 | [vue3-target.node-test.mjs](https://github.com/Proto-UI/Proto-UI/blob/c0228ad52281ee1045e7fb44ac0d957f371f4cc1/packages/compiler/test/vue3-target.node-test.mjs) | [app.ts.in and tabs-loader.ts.in](https://github.com/Proto-UI/Proto-UI/tree/c0228ad52281ee1045e7fb44ac0d957f371f4cc1/packages/compiler/test/consumers/vue3) |
| Vue 2 | [vue2-target.node-test.mjs](https://github.com/Proto-UI/Proto-UI/blob/36fecc274a9f45527f2c7acbbd12493ec3cb613a/packages/compiler/test/vue2-target.node-test.mjs) | [app.ts.in and tabs-loader.ts.in](https://github.com/Proto-UI/Proto-UI/tree/36fecc274a9f45527f2c7acbbd12493ec3cb613a/packages/compiler/test/consumers/vue2) |

The next consumer-test changes should port observable assertions into the current `host-state-*.node-test.mjs` suites and host fixtures, without restoring the per-host store runtimes:

- The Vue consumers exercise authored Badge projections and native styles, and Toggle controlled requests, acceptance and uncontrolled defaults. Extend the Web Components native Badge and Toggle observations and port the historical DeliveryBadge appearance, Unicode and additional SelectionControl cases.
- The Vue consumers exercise saved handles through hide and reveal, then through Vue 3 unmount and Vue 2 destroy. The hidden update reaches the retained button, and a retired handle rejects projection reads and returns disposed for actions.
- Vue 3 and Vue 2.6 dispatch resolved synchronous creation actions in registration order through their native mounted hook. Each successful action publishes before the next dispatch.
- The authored Transition runs its owned timer in Vue 2 and Vue 3. Its native case covers supersession, explicit cancellation after publication, owner retirement and late completion.
- The historical Tabs owner runs on both Vue hosts and Web Components: a selection changed during a load leaves it stale, and a retired owner withdraws its load.
- The Tabs panel cases run there too, each with its host's own provider and hiding: `provide` and `KeepAlive` on Vue, `ElementProvider` and `hidden` on Web Components. A hidden panel keeps its load, a moved one asks its new provider, and a removed one reports `disposed`.
- Preserve the Web Components Tabs sequence that supersedes beta with gamma, rejects the stale beta result, and aborts pending delta work on disposal. The historical Vue tests only resolve alpha before unmount/destroy; their presence does not establish equivalent supersession or pending-task cancellation coverage.
- The current Web Components consumer checks same-turn moves, terminal retirement, stale listeners and late reconnect for synchronous components. Port the historical Tabs disposal trace once the target supports child composition and owned tasks. Observe disposal after the disconnect checkpoint.
- The old Web Components fixture's `SelectionControl.prefix` input collides with `HTMLElement.prefix`. Port that scenario with an explicit source mapping and preserve the platform-name diagnostic.

These are implementation and conformance gaps under the existing foundation and authoring contracts, not new source restrictions. The linked proposal tests are historical references, not evidence that the current printers execute their full scope.
