# GPUI glass probe

Can GPUI show glass when the app says what is behind it? The answers are in [the GPUI backdrop record](../../internal/records/2026-12-24-liquid-glass-gpui-backdrop.md).

```sh
cd experiments/glass-gpui
mkdir -p out
cargo test --release -- --nocapture --test-threads=1
```

| File             | Content                                                             |
| ---------------- | ------------------------------------------------------------------- |
| `src/lib.rs`     | The source, a stand-in lens, and an element that paints the picture |
| `tests/glass.rs` | Pixels against a real renderer, the turn of the label, and the cost |

The tests need a Vulkan or OpenGL driver; a software driver is enough. The pictures go to `out/`.
