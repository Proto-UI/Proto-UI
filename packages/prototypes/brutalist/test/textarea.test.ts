import { describe, expect, it } from 'vitest';
import {
  AdaptToWebComponent,
  setElementProps,
  type WebComponentAdapterElement,
} from '@proto.ui/adapter-web-component';
import { styleContains } from '../../test-utils/style';
import { renderProtoStyleTokenCss } from '../../../cli/src/services/proto-style-css';
import { BrutalistTextareaRoot } from '../src/textarea';

type TextareaElement = WebComponentAdapterElement<typeof BrutalistTextareaRoot>;

AdaptToWebComponent(BrutalistTextareaRoot);

async function flush(): Promise<void> {
  for (let n = 0; n < 4; n++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function physicalTextarea(element: TextareaElement): HTMLTextAreaElement {
  const target = element.querySelector('textarea');
  if (!(target instanceof HTMLTextAreaElement)) {
    throw new Error('Brutalist Textarea physical host is missing');
  }
  return target;
}

describe('prototypes/brutalist: textarea', () => {
  it('inherits Base Textarea behavior on one styled native multiline target', async () => {
    const element = document.createElement('brutalist-textarea-root') as TextareaElement;
    setElementProps(element, {
      defaultValue: 'Draft',
      placeholder: 'Message',
      rows: 5,
      ariaLabel: 'Message',
      disabled: true,
    });
    document.body.appendChild(element);
    await flush();

    const target = physicalTextarea(element);
    expect(target.value).toBe('Draft');
    expect(target.defaultValue).toBe('Draft');
    expect(target.placeholder).toBe('Message');
    expect(Number(target.rows)).toBe(5);
    expect(target.disabled).toBe(true);
    expect(target.getAttribute('role')).toBe('textbox');
    expect(target.getAttribute('aria-label')).toBe('Message');
    expect(styleContains(target, 'flex')).toBe(true);
    expect(styleContains(target, 'min-h-[80px]')).toBe(true);
    expect(styleContains(target, 'w-full')).toBe(true);
    expect(styleContains(target, 'rounded-base')).toBe(true);
    expect(styleContains(target, 'resize-y')).toBe(true);
    expect(styleContains(target, 'border-2')).toBe(true);
    expect(styleContains(target, 'border-border')).toBe(true);
    expect(styleContains(target, 'bg-secondary-background')).toBe(true);
    expect(styleContains(target, 'text-foreground')).toBe(true);
    expect(styleContains(target, 'px-3')).toBe(true);
    expect(styleContains(target, 'py-2')).toBe(true);
    expect(styleContains(target, 'p-3')).toBe(false);
    expect(styleContains(target, 'selection:bg-main')).toBe(true);
    expect(styleContains(target, 'selection:text-main-foreground')).toBe(true);
    expect(styleContains(target, 'font-sans')).toBe(true);
    expect(styleContains(target, 'text-sm')).toBe(true);
    expect(styleContains(target, 'leading-6')).toBe(false);
    expect(styleContains(target, 'min-h-28')).toBe(false);
    expect(styleContains(target, 'shadow-[3px_3px_0_0_var(--pui-foreground)]')).toBe(false);
    expect(styleContains(target, 'ring-2')).toBe(false);
    expect(styleContains(target, 'ring-ring')).toBe(false);
    expect(styleContains(target, 'cursor-not-allowed')).toBe(true);
    expect(styleContains(target, 'opacity-50')).toBe(true);
    const css = renderProtoStyleTokenCss(
      (target.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean)
    );
    expect(css).not.toContain('Unsupported Proto UI style tokens');
    expect(css).toContain('min-height: 80px;');
    expect(css).toContain('padding-inline: 0.75rem;');
    expect(css).toContain('padding-block: 0.5rem;');
    expect(css).toContain('::selection');
    expect(target.children).toHaveLength(0);

    setElementProps(element, {
      defaultValue: 'Draft',
      placeholder: 'Message',
      rows: 5,
      ariaLabel: 'Message',
      disabled: false,
    });
    await flush();
    expect(styleContains(target, 'cursor-not-allowed')).toBe(false);
    expect(styleContains(target, 'opacity-50')).toBe(false);
    element.getExposes().focusSelf({ reason: 'keyboard' });
    await flush();
    expect(styleContains(target, 'ring-2')).toBe(true);
    expect(styleContains(target, 'ring-ring')).toBe(true);
    element.getExposes().blurSelf();
    await flush();
    expect(styleContains(target, 'ring-2')).toBe(false);
    expect(styleContains(target, 'ring-ring')).toBe(false);
    element.remove();
  });

  it('keeps uncontrolled edits and emits the Base valueChange protocol', async () => {
    const element = document.createElement('brutalist-textarea-root') as TextareaElement;
    const values: string[] = [];
    element.addEventListener('valueChange', (event: Event) => {
      values.push((event as CustomEvent<{ value: string }>).detail.value);
    });
    document.body.appendChild(element);
    await flush();

    const target = physicalTextarea(element);
    target.value = 'one\ntwo';
    target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertLineBreak' }));

    expect(values).toEqual(['one\ntwo']);
    expect(element.getExposes().value.get()).toBe('one\ntwo');
    element.remove();
  });

  it('projects state selector context onto the styled textarea surface', async () => {
    const element = document.createElement('brutalist-textarea-root') as TextareaElement;
    setElementProps(element, {
      disabled: true,
      readOnly: true,
    });
    document.body.appendChild(element);
    await flush();

    const target = physicalTextarea(element);
    expect(element.hasAttribute('data-disabled')).toBe(false);
    expect(element.hasAttribute('data-read-only')).toBe(false);
    expect(target.hasAttribute('data-disabled')).toBe(true);
    expect(target.hasAttribute('data-read-only')).toBe(true);
    expect(target.hasAttribute('data-pui-root')).toBe(false);
    expect(styleContains(target, 'opacity-50')).toBe(true);

    setElementProps(element, {
      disabled: false,
      readOnly: false,
    });
    element.update();
    await flush();

    expect(element.hasAttribute('data-disabled')).toBe(false);
    expect(element.hasAttribute('data-read-only')).toBe(false);
    expect(target.hasAttribute('data-disabled')).toBe(false);
    expect(target.hasAttribute('data-read-only')).toBe(false);
    expect(styleContains(target, 'opacity-50')).toBe(false);

    element.remove();
  });
});
