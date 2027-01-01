/// Numbers as people write them. A generated library imports this file only when
/// it writes or reads one.
library;

import 'dart:math' as math;

import 'proto_support.dart' show protoFormatNumber;

/// How a number is written, with the values of `Intl.NumberFormat`.
final class ProtoNumberOptions {
  const ProtoNumberOptions({
    this.style,
    this.currency,
    this.currencyDisplay,
    this.currencySign,
    this.useGrouping,
    this.minimumIntegerDigits,
    this.minimumFractionDigits,
    this.maximumFractionDigits,
    this.minimumSignificantDigits,
    this.maximumSignificantDigits,
    this.signDisplay,
  });
  final String? style, currency, currencyDisplay, currencySign, signDisplay;
  final bool? useGrouping;
  final double? minimumIntegerDigits;
  final double? minimumFractionDigits, maximumFractionDigits;
  final double? minimumSignificantDigits, maximumSignificantDigits;

  bool get _empty =>
      (style ?? currency ?? currencyDisplay ?? currencySign) == null &&
      (signDisplay ?? useGrouping ?? minimumIntegerDigits) == null &&
      (minimumFractionDigits ?? maximumFractionDigits) == null &&
      (minimumSignificantDigits ?? maximumSignificantDigits) == null;
}

/// Writes numbers in the languages of the application. Without it, and where it
/// gives null, a number is written in English. What it writes is also what a
/// text is read by.
String? Function(double value, String locale, ProtoNumberOptions options)?
protoNumberFormat;

String _writeNumber(double value, String locale, ProtoNumberOptions options) =>
    protoNumberFormat?.call(value, locale, options) ??
    _englishNumber(value, options);

bool _plainNumber(String locale, ProtoNumberOptions options) =>
    locale.isEmpty && options._empty || !protoCanFormat(locale, options);

/// [value] in the words of [locale]. Without a locale and options it is the
/// text of JavaScript.
String protoNumberText(
  double value,
  String locale,
  ProtoNumberOptions options,
) => !value.isFinite || _plainNumber(locale, options)
    ? protoFormatNumber(value)
    : _writeNumber(value, locale, options);

final _locale = RegExp(
  r'^([a-z]{2,3}|[a-z]{5,8})(-[a-z0-9]{1,8})*$',
  caseSensitive: false,
);

/// Whether there is such a format. Without one a number is written and read as
/// in JavaScript.
bool protoCanFormat(String locale, ProtoNumberOptions o) {
  bool oneOf(String? value, List<String> known) =>
      value == null || known.contains(value);
  bool within(double? value, double low, double high) =>
      value == null || value >= low && value <= high;
  bool ordered(double? low, double? high) =>
      low == null || high == null || low <= high;
  final money = o.style == 'currency';
  final currency = o.currency;
  final decimal = o.style == null || o.style == 'decimal';
  return (locale.isEmpty || _locale.hasMatch(locale)) &&
      oneOf(o.style, const ['decimal', 'currency', 'percent']) &&
      (currency == null
          ? !money
          : RegExp(r'^[A-Za-z]{3}$').hasMatch(currency)) &&
      oneOf(o.currencyDisplay, const [
        'symbol',
        'narrowSymbol',
        'code',
        'name',
      ]) &&
      oneOf(o.currencySign, const ['standard', 'accounting']) &&
      oneOf(o.signDisplay, const [
        'auto',
        'always',
        'never',
        'exceptZero',
        'negative',
      ]) &&
      within(o.minimumIntegerDigits, 1, 21) &&
      within(o.minimumFractionDigits, 0, 100) &&
      within(o.maximumFractionDigits, 0, 100) &&
      // Significant digits outrank the digits after the point.
      ((o.minimumSignificantDigits ?? o.maximumSignificantDigits) != null ||
          ordered(
            o.minimumFractionDigits,
            o.maximumFractionDigits ?? (decimal ? 20 : null),
          )) &&
      within(o.minimumSignificantDigits, 1, 21) &&
      within(o.maximumSignificantDigits, 1, 21) &&
      ordered(o.minimumSignificantDigits, o.maximumSignificantDigits) &&
      // English has no plural names of currencies.
      (!money ||
          o.currencyDisplay != 'name' ||
          protoNumberFormat?.call(1, locale, o) != null);
}

const _symbols =
    'AUD A\$|BRL R\$|CAD CA\$|CNY CN¥|EUR €|GBP £|HKD HK\$|ILS ₪|INR ₹|JPY ¥|'
    'KRW ₩|MXN MX\$|NZD NZ\$|PHP ₱|TWD NT\$|USD \$|VND ₫|XAF FCFA|XCD EC\$|'
    'XCG Cg.|XOF F\u202fCFA|XPF CFPF';
const _narrowSymbols =
    'AFN ؋|AMD ֏|AOA Kz|ARS \$|AUD \$|AZN ₼|BAM KM|BBD \$|BDT ৳|BMD \$|BND \$|'
    'BOB Bs|BSD \$|BWP P|BZD \$|CAD \$|CLP \$|CNY ¥|COP \$|CRC ₡|CUC \$|CUP \$|'
    'CZK Kč|DKK kr|DOP \$|EGP E£|FJD \$|FKP £|GEL ₾|GHS GH₵|GIP £|GNF FG|'
    'GTQ Q|GYD \$|HKD \$|HNL L|HRK kn|HUF Ft|IDR Rp|ISK kr|JMD \$|KGS ⃀|KHR ៛|'
    'KMF CF|KPW ₩|KYD \$|KZT ₸|LAK ₭|LBP L£|LKR Rs|LRD \$|MGA Ar|MMK K|MNT ₮|'
    'MUR Rs|MXN \$|MYR RM|NAD \$|NGN ₦|NIO C\$|NOK kr|NPR Rs|NZD \$|PKR Rs|'
    'PLN zł|PYG ₲|RON lei|RUB ₽|RWF RF|SBD \$|SEK kr|SGD \$|SHP £|SRD \$|'
    'SSP £|STN Db|SYP £|THB ฿|TOP T\$|TRY ₺|TTD \$|TWD \$|UAH ₴|UYU \$|XCD \$|'
    'ZAR R|ZMW ZK';
const _wholeCurrencies =
    'AFN ALL BIF CLP COP DJF GNF HUF IDR IQD IRR ISK JPY KMF KPW KRW LAK '
    'LBP MGA MMK PKR PYG RWF SLL SOS SYP UGX VND VUV XAF XOF XPF YER';
const _thousandthCurrencies = 'BHD JOD KWD LYD OMR TND';

String _currencySymbol(String code, String? display) {
  String? find(String table) {
    for (final entry in table.split('|')) {
      if (entry.startsWith('$code ')) return entry.substring(4);
    }
    return null;
  }

  final text =
      switch (display) {
        'code' => null,
        'narrowSymbol' => find(_narrowSymbols) ?? find(_symbols),
        _ => find(_symbols),
      } ??
      code;
  return RegExp(r'[\p{L}.]$', unicode: true).hasMatch(text)
      ? '$text\u00a0'
      : text;
}

/// Digits and the place of their decimal point.
final class _Decimal {
  _Decimal(double value) {
    final text = protoFormatNumber(value).split('e');
    final parts = text[0].split('.');
    digits.addAll(parts.join().codeUnits.map((unit) => unit - 0x30));
    point =
        parts[0].length + (text.length > 1 ? double.parse(text[1]).toInt() : 0);
    while (digits.isNotEmpty && digits.first == 0) {
      digits.removeAt(0);
      point--;
    }
  }

  final digits = <int>[];
  int point = 0;

  /// Keeps [count] digits, a half rounded away from zero.
  void round(int count) {
    if (count >= digits.length) return;
    final up = count >= 0 && digits[count] >= 5;
    digits.length = count < 0 ? 0 : count;
    if (up) {
      var at = digits.length - 1;
      while (at >= 0 && digits[at] == 9) {
        digits[at--] = 0;
      }
      if (at >= 0) {
        digits[at]++;
      } else {
        digits.insert(0, 1);
        point++;
      }
    }
    while (digits.isNotEmpty && digits.last == 0) {
      digits.removeLast();
    }
  }

  String write(int from, int to) => [
    for (var at = from; at < to; at++)
      at >= 0 && at < digits.length ? digits[at] : 0,
  ].join();
}

String _englishNumber(double value, ProtoNumberOptions o) {
  final code = o.currency?.toUpperCase() ?? '';
  final number = _Decimal(value.abs());
  final (usualLeast, usualMost) = switch (o.style) {
    'currency' when _wholeCurrencies.contains(code) => (0, 0),
    'currency' when _thousandthCurrencies.contains(code) => (3, 3),
    'currency' => (2, 2),
    'percent' => (0, 0),
    _ => (0, 20),
  };
  if (o.style == 'percent') number.point += 2;
  final int places;
  final leastDigits = o.minimumSignificantDigits?.toInt();
  final mostDigits = o.maximumSignificantDigits?.toInt();
  if (leastDigits != null || mostDigits != null) {
    number.round(mostDigits ?? 21);
    // A zero has one significant digit before its point.
    places = (leastDigits ?? 1) - (number.digits.isEmpty ? 1 : number.point);
  } else {
    final least = o.minimumFractionDigits?.toInt();
    final most = o.maximumFractionDigits?.toInt();
    number.round(number.point + (most ?? math.max(usualMost, least ?? 0)));
    places = least ?? math.min(usualLeast, most ?? usualLeast);
  }
  final zero = number.digits.isEmpty;
  if (zero) number.point = 0;
  final (digits, point) = (number.digits, number.point);
  final whole = o.minimumIntegerDigits?.toInt() ?? 1;
  final integer = number.write(math.min(0, point - whole), point);
  final fraction = number.write(
    point,
    math.max(digits.length, point + math.max(0, places)),
  );
  final text = StringBuffer();
  for (var at = 0; at < integer.length; at++) {
    if (at > 0 && (integer.length - at) % 3 == 0 && o.useGrouping != false) {
      text.write(',');
    }
    text.write(integer[at]);
  }
  if (fraction.isNotEmpty) text.write('.$fraction');
  final negative = value.isNegative;
  final sign = switch (o.signDisplay) {
    'never' => '',
    'exceptZero' || 'negative' when zero => '',
    'always' || 'exceptZero' when !negative => '+',
    _ => negative ? '-' : '',
  };
  if (o.style == 'percent') return '$sign$text%';
  if (o.style != 'currency') return '$sign$text';
  final symbol = _currencySymbol(code, o.currencyDisplay);
  return sign == '-' && o.currencySign == 'accounting'
      ? '($symbol$text)'
      : '$sign$symbol$text';
}

/// Direction marks are no syntax of numbers, and every space groups alike.
String _cleanNumber(String text) => text
    .replaceAll(RegExp('[\u061c\u200e\u200f]'), '')
    .replaceAll(RegExp('[\u00a0\u202f]'), ' ');

/// How a format separates and groups, read off what it writes.
final class _NumberSymbols {
  _NumberSymbols(String locale, ProtoNumberOptions options) {
    const simple = ProtoNumberOptions(useGrouping: false);
    for (var digit = 0; digit < 10; digit++) {
      final shown = _cleanNumber(
        _writeNumber(digit.toDouble(), locale, simple),
      );
      if (shown.isNotEmpty) _digits[shown.runes.last] = digit;
    }
    final below = _cleanNumber(_writeNumber(-1, locale, simple));
    final sign = String.fromCharCodes(
      below.runes.takeWhile((rune) => digit(rune) == null),
    );
    if (sign.isNotEmpty) minus = sign;
    final shown = _cleanNumber(
      _writeNumber(
        -1234567890123.45,
        locale,
        ProtoNumberOptions(
          style: options.style,
          currency: options.currency,
          currencyDisplay: options.currencyDisplay,
          currencySign: options.currencySign,
          useGrouping: true,
          minimumFractionDigits: 1,
          maximumFractionDigits: 2,
        ),
      ),
    );
    // The runs of digits with what stands before each.
    final runs = <(String, int)>[];
    final between = StringBuffer();
    var inside = false;
    for (final rune in shown.runes) {
      if (digit(rune) == null) {
        between.writeCharCode(rune);
        inside = false;
      } else if (inside) {
        final (before, length) = runs.removeLast();
        runs.add((before, length + 1));
      } else {
        runs.add((between.toString(), 1));
        between.clear();
        inside = true;
      }
    }
    if (runs.length > 1) decimal = runs.removeLast().$1;
    if (runs.length > 1) {
      final last = runs.removeLast();
      group = last.$1;
      primary = last.$2;
      secondary = runs.length > 1 ? runs.last.$2 : primary;
    }
  }

  final _digits = <int, int>{};
  String decimal = '.', group = ',', minus = '-';
  int primary = 3, secondary = 3;

  int? digit(int rune) => switch (rune) {
    >= 0x30 && <= 0x39 => rune - 0x30,
    >= 0xff10 && <= 0xff19 => rune - 0xff10,
    _ => _digits[rune],
  };

  double? number(String text, {required bool percent}) {
    var source = [
      for (final rune in text.runes)
        '${digit(rune) ?? String.fromCharCode(rune)}',
    ].join();
    var negative = false;
    for (final sign in [minus, '-', '\u2212']) {
      if (source.startsWith(sign)) {
        source = source.substring(sign.length);
        negative = true;
        break;
      }
    }
    if (!negative && source.startsWith('+')) source = source.substring(1);
    final parts = source.split(decimal);
    final chunks = parts[0].split(group);
    final fraction = parts.length > 1 ? parts[1] : '';
    final whole = chunks.join();
    final grouped =
        chunks.length == 1 ||
        chunks.last.length == primary &&
            chunks.first.isNotEmpty &&
            chunks.first.length <= secondary &&
            chunks
                .sublist(1, chunks.length - 1)
                .every((chunk) => chunk.length == secondary);
    if (parts.length > 2 ||
        !grouped ||
        !RegExp(r'^[0-9]+$').hasMatch('$whole$fraction')) {
      return null;
    }
    final shown = double.parse('${negative ? '-' : ''}0$whole.${fraction}0');
    final value = percent ? shown / 100 : shown;
    return value.isFinite ? value : null;
  }

  /// What stands before, in and after the digits of [text].
  (String, String, String)? split(String text) {
    final runes = text.runes.toList();
    final first = runes.indexWhere((rune) => digit(rune) != null);
    if (first < 0) return null;
    final end = runes.lastIndexWhere((rune) => digit(rune) != null) + 1;
    return (
      String.fromCharCodes(runes, 0, first),
      String.fromCharCodes(runes, first, end),
      String.fromCharCodes(runes, end),
    );
  }
}

final _plainText = RegExp(r'^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$');

/// The number that [text] writes in that format, with or without its
/// adornments, or NaN.
double protoNumberFrom(String text, String locale, ProtoNumberOptions options) {
  if (_plainNumber(locale, options)) {
    final source = text.trim();
    if (!_plainText.hasMatch(source)) return double.nan;
    final value = double.parse(source);
    return value.isFinite ? value : double.nan;
  }
  final symbols = _NumberSymbols(locale, options);
  final percent = options.style == 'percent';
  final source = _cleanNumber(text).trim();
  final raw = symbols.number(source, percent: percent);
  if (raw != null) return raw;
  final given = symbols.split(source);
  if (given == null) return double.nan;
  final amount = symbols.number(given.$2, percent: percent);
  if (amount == null) return double.nan;
  // What stands around the digits must be exactly what the format writes around
  // that number.
  for (final value in [amount, -amount]) {
    final written = symbols.split(
      _cleanNumber(_writeNumber(value, locale, options)),
    );
    if (written?.$1 == given.$1 && written?.$3 == given.$3) return value;
  }
  return double.nan;
}
