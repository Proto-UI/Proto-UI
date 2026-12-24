import 'dart:ui' as ui;
import 'package:flutter/widgets.dart';

/// [outset] is how far the filtered region reaches past the part.
class Glass extends StatelessWidget {
  const Glass(
    this.program, {
    super.key,
    required this.part,
    required this.outset,
    required this.texture,
    this.mode = 0,
    this.grouped = false,
  });
  final ui.FragmentProgram program;
  final Rect part;
  final double outset;

  /// The part box in the coordinates of the bound texture.
  final Rect texture;
  final double mode;

  /// Whether it reads the backdrop that its [BackdropGroup] shares.
  final bool grouped;
  @override
  Widget build(BuildContext context) {
    final shader = program.fragmentShader()
      ..setFloat(2, texture.left)
      ..setFloat(3, texture.top)
      ..setFloat(4, texture.width)
      ..setFloat(5, texture.height)
      ..setFloat(6, texture.height / 3)
      ..setFloat(7, mode);
    return Positioned.fromRect(
      rect: part.inflate(outset),
      child: ClipRect(
        child: (grouped ? BackdropFilter.grouped : BackdropFilter.new)(
          filter: ui.ImageFilter.shader(shader),
          child: const SizedBox.expand(),
        ),
      ),
    );
  }
}

/// No backdrop filter: the shader samples [behind], a picture that the app took of its background.
class CapturedGlass extends CustomPainter {
  CapturedGlass(this.program, this.behind, this.part);
  final ui.FragmentProgram program;
  final ui.Image behind;
  final Rect part;
  @override
  void paint(Canvas canvas, Size size) {
    final shader = program.fragmentShader()
      ..setFloat(0, size.width)
      ..setFloat(1, size.height)
      ..setFloat(2, part.left)
      ..setFloat(3, part.top)
      ..setFloat(4, part.width)
      ..setFloat(5, part.height)
      ..setFloat(6, part.height / 3)
      ..setFloat(7, 0)
      ..setImageSampler(0, behind);
    canvas.drawRect(part.inflate(48), Paint()..shader = shader);
  }

  @override
  bool shouldRepaint(_) => true;
}

/// Stripes and lines, so that a bend shows.
class Backdrop extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(Offset.zero & size, Paint()..color = const Color(0xFFF2F2F7));
    for (var i = 0; i < 40; i++) {
      canvas.drawRect(
        Rect.fromLTWH(i * 20, 0, 10, size.height),
        Paint()..color = HSLColor.fromAHSL(1, i * 27 % 360, .8, .55).toColor(),
      );
    }
    for (var y = 0.0; y < size.height; y += 30) {
      canvas.drawRect(Rect.fromLTWH(0, y, size.width, 3), Paint()..color = const Color(0xFF000000));
    }
  }

  @override
  bool shouldRepaint(_) => false;
}
