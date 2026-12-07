import type { ReactNode } from 'react';

import type { Locale, SpecLocalizedText } from '../types';

export function formatLocalizedText(value: SpecLocalizedText, locale: Locale): string {
  if (typeof value === 'string') return value;

  if (locale === 'zh') {
    return value['zh-CN'] ?? value.en ?? '';
  }

  return value.en ?? value['zh-CN'] ?? '';
}

export function renderInlineText(value: string): ReactNode {
  const parts = value.split(/(`[^`]+`)/g);

  return parts.map((part, index) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return <code key={index}>{part.slice(1, -1)}</code>;
    }

    return part;
  });
}

export function renderLocalizedText(value: SpecLocalizedText, locale: Locale): ReactNode {
  return renderInlineText(formatLocalizedText(value, locale));
}

export function formatCardinality(cardinality: { min: number; max: number | '*' }): string {
  return `${cardinality.min}..${cardinality.max}`;
}

export function formatPartialCardinality(cardinality: {
  min?: number;
  max?: number | '*';
}): string {
  const min = cardinality.min ?? '*';
  const max = cardinality.max ?? '*';
  return `${min}..${max}`;
}
