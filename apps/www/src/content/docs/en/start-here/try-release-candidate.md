---
title: 'Archived: 0.3.0-rc.1 release candidate'
description: 'Historical archive for the Proto UI 0.3.0-rc.1 prerelease (superseded by 0.3.0)'
---

**Archived guide:** Proto UI `0.3.0-rc.1` was a prerelease on the 0.3 line and has been superseded by the stable [Proto UI 0.3.0](https://github.com/Proto-UI/Proto-UI/releases/tag/v0.3.0) release on npm `latest`. Follow the [Quick Start](/en/start-here/quick-start/) for current installation commands.

To reproduce the historical `0.3.0-rc.1` prerelease in an existing React application, run:

```sh
npx @proto.ui/cli@0.3.0-rc.1 --help
npx @proto.ui/cli@0.3.0-rc.1 init
npx @proto.ui/cli@0.3.0-rc.1 add react shadcn-button
```

The CLI installs `@proto.ui/adapter-react` and `@proto.ui/prototypes-shadcn` at `0.3.0-rc.1`. Keep your project's `@proto.ui/*` dependencies pinned to the exact same version.

Import the generated `src/styles/proto-ui-style.css` into your application once and use `ShadcnButton` from `proto-ui/components/react`. See the [stylesheet](/en/start-here/quick-start/#import-styles) and [component import](/en/start-here/quick-start/#add-component) steps for the file examples.

For Vue 3 or Web Components, replace `react` with `vue` or `wc` in the add command. In a Vue 2.6 application, use `vue2` and import from the generated `proto-ui/components/vue2` entry.

[Historical release notes and assets](https://github.com/Proto-UI/Proto-UI/releases/tag/v0.3.0-rc.1)
