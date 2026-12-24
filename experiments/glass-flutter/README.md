# Flutter glass probe

Can a fragment shader see what is behind a Flutter widget? The answers are in [the Flutter backdrop record](../../internal/records/2026-12-24-liquid-glass-flutter-backdrop.md).

```sh
cd experiments/glass-flutter
flutter test --enable-impeller # first: Skia is compared with its picture
flutter test                   # Skia
```

| File                   | Content                                                                 |
| ---------------------- | ----------------------------------------------------------------------- |
| `shaders/lens.frag`    | A lens with a rim and a shadow outside its box; no model of Apple glass |
| `lib/glass.dart`       | The filter, the painter for a captured background, and the test scene   |
| `test/glass_test.dart` | One case for each question; every case saves its picture in `out/`      |

![Six results of the probe](result.png)
