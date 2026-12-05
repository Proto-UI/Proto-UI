# Duostrap projection (draft)

A private, unreleased, real Base-inheriting projection source package. It is a partial increment of [#792](https://github.com/Proto-UI/Proto-UI/issues/792), not a complete library or a published install target. Every implemented part keeps its Base state, event, context and accessibility owner.

| Component | Real parts / owner | Duostrap reference and deliberate difference |
| --- | --- | --- |
| Button | Button / `asButton()` | [Archived buttons](https://getbootstrap.com/2.3.2/base-css.html#buttons), seven-color gradient and raised/inset grammar; stronger focus ring, fixed upstream 4px/12px padding and 14px/20px type, no jQuery |
| Checkbox | Root + Indicator / `asCheckboxRoot()` + `asCheckboxIndicator()` | [Archived forms](https://getbootstrap.com/2.3.2/base-css.html#forms); compact neutral beveled square in all states, with an independent dark glyph and focus-only blue edge; the [LuCI Bootstrap continuation](https://github.com/openwrt/luci/blob/openwrt-21.02/themes/luci-theme-bootstrap/htdocs/luci-static/bootstrap/cascade.css) is a reference, not the original skin |
| Switch | Root + Thumb / `asSwitchRoot()` + `asSwitchThumb()` | Design-language extension with a recessed gray or blue housing and a square, full-height moving face, inspired by [early Bootstrap Switch](https://github.com/Bttstrp/bootstrap-switch/blob/v1.8.0/static/stylesheets/bootstrap-switch.css); core 2.3.2 has no Switch |
| Toggle | Toggle / `asToggle()` | Design-language extension using [stateful button appearance](https://getbootstrap.com/2.3.2/javascript.html#buttons); Base owns active state, not the original jQuery plugin |
| Input | Root / `asInputRoot()` and its modules | [Archived text fields](https://getbootstrap.com/2.3.2/base-css.html#forms); one host-owned single-line editor, white field, compact spacing, 4px corner and inset shadow |
| Textarea | Root / `asTextareaRoot()` and its modules | [Archived textarea](https://getbootstrap.com/2.3.2/base-css.html#forms); one host-owned multiline editor, inherited IME and stable controlledness, vertical resize |
| Separator | Root / `asSeparatorRoot()` | Simplified palette-derived hr/divider extension; 1px horizontal/vertical family-border divider without upstream two-edge styling or default margins |

Text controls and Toggle use normal 14/20 typography at a 16px root. Input/Textarea retain the archived `forms.less` `@gray` ink (`#555`), distinct from body/Button `@grayDark` (`#333`). Checkbox/Switch parts derive value from their root context; they never own a competing value. Input/Textarea preserve inherited modules and render no authored second editor. Duostrap had no standard dark theme. Proto UI supplies an explicit dark page/surface adaptation with contrast-safe foreground and muted text. Historically light Button, Select and editor surfaces keep their paired light-background ink; composed Dialog, Drawer, Popover and calendar surfaces use the matching semantic palette. The simplified Separator follows that palette's border (`#ccc` in light, `#5a5a5a` in dark); it does not copy the upstream two-edge horizontal rule. This is not a claim of upstream dark-theme parity. Consumers select font resources; the reference stack is Helvetica Neue, Helvetica, Arial, sans-serif.

All component paint lives in Prototype tokens, Rule contributions and the shared finite physical token translator. Load family `renderThemeCss()` plus CSS generated from its source by `collectProtoStyleTokens` / `renderProtoStyleTokenCss`. The generated draft preset uses that same source vocabulary. Consumers own fonts, outer layout and theme activation. [Attribution and deliberate changes](THIRD_PARTY_NOTICES.md) travel with the source; the public CLI archive independently contains the Apache license and notice for its derived values.

The bilingual `/en/ui-libraries/duostrap/` and `/zh-cn/ui-libraries/duostrap/` pages expose the implemented kinds and recipes, using Duostrap Select parts and Text labels with the page's four-Web runtime switcher.

The Button fixture is `/en/test/new-projection-families/`; the controls fixture is `/en/test/bootstrap-state-controls/`. A prepared read-only Actions workflow binds real browser evidence to the exact candidate SHA. Local simulated-host, physical CSS, source/preset and package checks do not establish real browser paint, general Prototype Compiler, GPUI, Flutter or Qt conformance. Source-derived GPUI token data preserves unsupported-property diagnostics and is not native component execution. #792 stays open for all remaining Base parts and host/compiler evidence.

Select has eleven direct parts: Root, Trigger, Value, Content, Surface, Viewport, Item, ItemText, Group, Label and Separator. Content owns the pinned dropdown-menu chrome, Surface is structural and Viewport is the one scrollport. Compose Content > Surface > Viewport > Item > ItemText, with named Groups and contentless Separators inside Viewport. Select is a button-dropdown design-language extension, not native HTML select or jQuery API parity. Private `/select` and `/text` CLI entries require explicit workspace source mode. All eight Text axes are retained, with no user-selection override.

## Field (draft workspace source)

The `./field` subpath exports `fieldRoot`, `fieldLabel`, `fieldControl`, `fieldDescription`, `fieldError` and `fieldValidity`. Root owns validation and consumer-owned async request leases; the default Control owns one host text editor. All six atoms share the same Base protocol, including controlled validity, required/length checks, disabled/readOnly, exact label/help/error relationships and stale-result rejection.

`fieldTextarea`, `fieldSelectTrigger` and `fieldSwitch` reuse the corresponding standalone family recipe through the exact matching Base optional-Field composition. Field remains the sole invalid/pending, policy and relationship owner; ordinary controls do not absorb nearby Field state.

This is not Fieldset/Form or form submission. Native TextControl transport, OS accessibility, browser screenshots and optical/GPUI evidence remain separate gates. Package source and synthetic-DOM tests do not imply stable release admission.

## Base draft projection sources

The workspace additionally contains passive regions, Image, Table, Transition, Radio Group, Scroll Area, Dialog, Hover Card, Tooltip, Drawer Header/Footer, the optional Tabs Indicator, separate scalar/indexed Slider families, and the existing form, search/navigation, data and collection compositions. Every entry preserves its actual Base owner/modules/render. Semantic-only coordinators and helper boundaries are not extra widgets. Modern parts without a Duostrap counterpart are explicit Proto extensions, not retroactive upstream component or plugin parity.

All historical comparisons are pinned to `twbs/bootstrap@b4c4072679943773a7582daa63f545ba818fa627`. Source pixel units, palette, shadows and supplied slots remain distinct from deliberate readable-label/focus extensions. Dialog and AlertDialog now declare containing-block top -25% to 10% with independent 300ms ease-out geometry and linear opacity; their masks use a 150ms fade to the semantic opacity-80 baseline. Progress declares a typed 600ms ease width transition through the shared resident-motion protocol. These declarations preserve their inherited Base owners. The ordinary Button declares its entry-only 100ms channel.

Motion gaps remain explicit: Collapse needs measured height interpolation, Carousel needs retained incoming/outgoing slide choreography, and optional active Progress stripes need a repeating-motion capability. The bounded Progress browser profile covers document and direct Shadow; the experimental split profile still rejects its unresolved Track clipping token. Static paint and zero-duration presence do not satisfy these remaining gaps. Parent-owned exact-head execution, package/CLI consumers, four-Web paint, accessibility, Compiler and native hosts remain separate evidence gates. The [part and motion inventory](PART_INVENTORY.md) lists every current authored part and retained condition.

## Text-capable Thumbnail composition

The Library entry composes the existing passive Surface (`outline`, `raised`) and Text, following the archived 2.3.2 Thumbnail instead of a modern Card. Default Surface (`outline`, no elevation) remains neutral. The explicit raised recipe uses the #ddd frame and 0/1/3px shadow; native-link `solid` Surface shares Button's classic primary gradient and pressed paint without inheriting Button interaction. Its native anchor remains the navigation/focus owner.

Text's `sm` + `normal` supplies 14/20 typography at a 16px root; `2xl` + `relaxed` supplies 24.5/40. Rem dimensions scale with text settings. The website supplies only composition spacing, while these family prototypes own paint/type and real Runtime server snapshots. This introduces no new component kind, public CLI entry, homepage eligibility or exact-browser acceptance claim.

## Local draft artifacts

`pnpm run build:draft` refreshes the public prerequisite `dist` trees in the workspace through the normal package compiler, then builds and stages the existing draft entries and dependency closure in a fresh temporary directory. `pnpm run pack:draft` additionally produces local tarballs. The JSON receipt identifies every artifact and its draft-only status. Both commands run from this package directory.

These are private, release-excluded development artifacts (`0.0.0-draft`, `private: true`) for local testing only and must not be uploaded to npm.

Run `pnpm -w test:draft-packages` from the repository root for the complete offline tarball install, JavaScript ESM and strict NodeNext declaration smoke. Run this build-bearing suite separately from other package builds.

The draft builder admits only the two named prototype families and their current dependency shape. It is not a general private-package build API; adding workspace dependencies that occur only in peer or optional fields requires extending and testing its closure planning first.

Button default/primary preserve the archived CSS pixel dimensions when the root font size changes. This supersedes the initial scalable-metrics deviation for Button only; other projections retain their separately tracked sizing work. Browser zoom and native/compiler verification are separate from root-font tests.

Button size accepts `default`, `large`, `small`, and `mini` (default `default`) for both variants. Fixed v2.3.2 padding/font/radius/height values are respectively `4px 12px / 14px / 4px / 30px`, `11px 19px / 17.5px / 6px / 44px`, `2px 10px / 11.9px / 3px / 26px`, and `0px 6px / 10.5px / 3px / 22px`; all retain 20px line height and 1px borders. Height values describe a single line, not an added fixed-height constraint. Link/block and icon-sprite offsets are not included.

Button variants are `default`, `primary`, `warning`, `danger`, `success`, `info`, and `inverse`. The v2.3.2 text shadows and final modern-browser border colors are retained. Hover/focus keeps the gradient at its -15px endpoint; pressed/disabled removes it. The stronger focus-visible ring remains. Ordinary enabled hover/focus enters that background position in 100ms with linear easing; leaving both states returns immediately, as in pinned `buttons.less`. Disabled and navbar context revoke the transition. Generated Web CSS also cancels it when the host requests reduced motion, while retaining the final paint. Only background position interpolates: geometry, images, color, border and shadow remain discrete. Full contrast/target acceptance remains separate. Complete finite paint recipes respect current token-group merging; old passive exports remain unchanged for other component owners.

`bootstrap-button-motion.browser.test.ts` records actual native pointer/Tab entry, browser transition events and rendered intermediate positions from the public four-Web fixture. It separately exercises mid-motion disabled/navbar updates, Chromium reduced-motion preference changes, disposal and same-owner recovery. The independent opt-in Actions step preserves all 96 runtime/theme/phase terminals; a unit pass or authored script does not count as native execution. The public fixture's controlled prop/lifecycle updates and emulated media are identified in its manifest. No physical-device or non-Web result is inferred.

### Navbar composition

The public Button additionally accepts `colorContext: 'navbar'` for commands placed on the Proto UI blue navbar. It keeps the same Base Button owner and size/variant inputs, with transparent resting paint, white ink, bounded hover/pressed feedback, and a white keyboard-focus ring. Omitting or removing `colorContext` restores the ordinary variant. This opt-in context does not change existing imports, default Button paint, activation, or disabled behavior. It is a Proto UI adaptation, not an eighth upstream Button variant.

Passive Surface uses the same opt-in context only with `actionProfile: 'none'` and `variant: 'transparent'`. The consumer supplies hover, pressed, current and focus-visible facts from its native link; Surface neither activates navigation nor owns a second focus target. Current/pressed links get an inset state without moving their layout. Ordinary panels and the Button action profile ignore this context.

The www composition fixes its reference to [`twbs/bootstrap@b4c4072679943773a7582daa63f545ba818fa627`](https://github.com/twbs/bootstrap/tree/b4c4072679943773a7582daa63f545ba818fa627): `less/navbar.less` and `less/variables.less` specify the 40px desktop row, 30px controls, 20px/200-weight brand and 10px 15px navigation padding. Website geometry is passed through public `surfaceStyle`; family prototypes still own all component paint. The blue/dark palettes, 44px mobile targets, accessible focus treatment, and contemporary settings/search composition are explicit adaptations. The native anchor, preferences subtree and disclosure owner survive responsive docking and theme changes.

`bootstrap-navbar.browser.test.ts` exercises the homepage across WC, React, Vue 3, and Vue 2, the documentation navbar, and same-instance Button palette restoration, and runs in the scheduled `ci-production-suites.yml` Nightly browser shards.
