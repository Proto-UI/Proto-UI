import { afterEach, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { duostrapButtonFlatFill, duostrapButtonRestFill } from '../src/button/paint';
import * as duostrapForm from '../src/form';

for (const proto of Object.values(duostrapForm))
  if (typeof proto === 'object' && proto && 'setup' in proto) AdaptToWebComponent(proto as any);

const flush = async () => {
  for (let i = 0; i < 35; i++) await Promise.resolve();
};

const tokens = (element: Element) => (element.getAttribute('data-pui-style') ?? '').split(/\s+/);

const TEXT_BORDER = {
  default: {
    text: 'text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)]',
    border: 'border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)]',
  },
  colored: {
    text: 'text-paint-[#fff_0_-1px_0_rgb(0_0_0/25%)]',
    border: 'border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_rgb(0_0_0/25%)_rgb(0_0_0/10%)]',
  },
} as const;

afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});

for (const action of ['submit', 'reset'] as const)
  for (const variant of [
    'default',
    'primary',
    'danger',
    'success',
    'info',
    'warning',
    'inverse',
  ] as const)
    it(`Duostrap ${variant} Form ${action} keeps variant paint while disabled`, async () => {
      const root = document.createElement('duostrap-form-root') as any;
      const control = document.createElement(`duostrap-form-${action}`) as any;
      setElementProps(root, { disabled: true });
      setElementProps(control, { variant });
      control.textContent = action;
      root.append(control);
      document.body.append(root);
      await flush();

      const textBorder = variant === 'default' ? TEXT_BORDER.default : TEXT_BORDER.colored;
      const disabled = tokens(control);
      expect(disabled).toContain(textBorder.text);
      expect(disabled).toContain(textBorder.border);
      expect(disabled).toContain(duostrapButtonFlatFill[variant]);
      expect(disabled).not.toContain(duostrapButtonRestFill[variant]);
      expect(disabled).toContain('shadow-none');
      expect(disabled).toContain('opacity-65');
      expect(disabled).toContain('cursor-default');

      setElementProps(root, { disabled: false });
      await flush();
      const enabled = tokens(control);
      expect(enabled).toContain(textBorder.text);
      expect(enabled).toContain(textBorder.border);
      expect(enabled).toContain(duostrapButtonRestFill[variant]);
      expect(enabled).not.toContain(duostrapButtonFlatFill[variant]);
      expect(enabled).not.toContain('shadow-none');
      expect(enabled).not.toContain('opacity-65');
      expect(enabled).not.toContain('cursor-default');
    });
