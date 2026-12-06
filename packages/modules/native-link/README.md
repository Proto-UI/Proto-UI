# @proto.ui/module-native-link

Portable native navigation target module, declared statically via `declareNativeLink()` and bound during setup via `asNativeLink()`.

## Usage

Call `sync({ href, target, rel, disabled })` in callback scope to update destination attributes (omitted fields reset). Relative routes and `http`, `https`, `mailto`, `tel`, `sms`, `ftp`, and `ftps` schemes are accepted; unsupported schemes and control characters fail closed to no destination. `target="_blank"` appends `noopener` while preserving explicit `rel` tokens.

The browser owns URL previews, modifier/middle clicks, and default navigation. `on('navigate', ...)` delivers a read-only observation (`{ href, target, rel, modified }`) after native default processing. Disabled targets omit `href`, set `aria-disabled`, and leave tab order.

## Web host support

React, Vue 3, and Vue 2 render a native `<a>` root; Web Components (light DOM and direct Shadow DOM) render an inner `<a>` inside the custom-element host. Split Shadow DOM is not supported.

## License

MIT
