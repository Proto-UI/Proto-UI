# Styles that read a state

A style can read an exposed number state of its part, as in `left-[calc(var(--pui-percentage)*1%)]`. The Web roots write that custom property in the same update as the style, with the name and the text of the Adapters. A part publishes only the states that a style reads. With `styleTokens: 'attribute'` it publishes every exposed number state, like the Adapters, because the caller's style sheet may read them. [Chromium test](../../packages/compiler/test/style-variables-browser.node-test.mjs) · [Rules](../../packages/compiler/test/style-variables.node-test.mjs)

## Scope & Limits

This page covers `var(--pui-<state>)` in the styles of a compiled part. The [Adapter's module](../../spec/modules/M-EXPOSE-STATE-WEB-0001.yaml) owns the names.

## Who publishes the state

- A custom property inherits. When only a part around the reader exposes the state, that part publishes it. Both must be in one module, and the part around must compose the reader or contain its role in a family.
- A `style-variable` error at the style reports a state without a number value there. A state of a family member in another module gets it too. Expose the state from the reader, as the official parts do.
- Flutter rejects such a style because its style resolver receives only the tokens. GPUI lowers `--pui-percentage` as a width fraction of the styled element when a part reads its own exposed state only in `w-[calc(var(--pui-percentage)*1%)]` width tokens, and rejects every other read, including one inherited from a surrounding part.
- **Known gap:** any other name counts as a variable of the theme, because the names of a theme are unknown to the compiler.
