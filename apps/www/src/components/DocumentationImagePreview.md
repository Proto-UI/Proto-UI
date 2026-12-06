# Documentation image preview

`DocumentationImagePreview.astro` mounts a page-level image lightbox service on documentation routes via `PageFrame.astro`.

## Architecture

- **`documentation-image-controls.ts`**: Web Component bridge composing Base Button (thumbnail trigger), Base Dialog Content/Mask (modal presence, outside-press dismissal, focus restoration), and active design-family Surface/Text/Close controls.
- **`documentation-image-geometry.ts`**: Computes viewport contain rectangles and source-to-contain transforms from live element bounds, falling back to fade/contain when the source is removed or offscreen.
- **`documentation-image-zoom.css`**: Styles the frameless contain presentation and consumes the Base Transition phase attributes for opening/closing motion and reduced-motion handling.

## Eligibility and SVG subset

- Enhances rendered `img` and top-level static `svg` elements inside `[data-doc-flow]` (preserving `<picture>`, `alt`, and `<figcaption>`).
- Skips media inside links, native controls, demos, `contenteditable`, code blocks, empty `alt`, or `data-image-preview="off"`.
- Inline SVGs are filtered to a static presentation subset (`svg`, `g`, basic shapes, `path`, `text`/`tspan`, `title`, `desc`) and loaded via a revocable blob URL on an `img` element; unsupported elements fall back to their original display.
