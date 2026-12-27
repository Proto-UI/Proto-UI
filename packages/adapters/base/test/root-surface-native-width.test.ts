import { expect, it } from 'vitest';
import { definePrototype, tw, type RunHandle } from '@proto.ui/core';
import { declareTextControl } from '@proto.ui/module-text-control';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';

it.each(['single', 'multiline'] as const)(
  'explicit %s editors share only canonical full width with their logical boundary',
  async (lineMode) => {
    let run!: RunHandle<any>;
    const Element = AdaptToWebComponent(
      definePrototype<{ wide?: boolean }>({
        name: `explicit-native-width-${lineMode}`,
        rootSurface: {
          resolution: { kind: 'declared', tag: lineMode === 'single' ? 'input' : 'textarea' },
          layout: { kind: 'explicit', targets: { 'web-components': 'inline-block' } },
        },
        modules: [declareTextControl({ content: 'plain-text', lineMode, engine: 'host' })],
        setup(def) {
          def.props.define({ wide: { type: 'boolean', default: true } });
          def.feedback.style.use(tw('min-w-0 grow px-3 border'));
          def.rule({
            when: (w) => w.prop('wide').eq(true),
            intent: (i) => i.feedback.style.use(tw('w-full')),
          });
          def.lifecycle.onCreated((r) => {
            run = r;
          });
          return () => null;
        },
      })
    );
    const shell = new Element();
    shell.setAttribute('data-pui-style', 'caller-owned');
    document.body.append(shell);
    const flush = async () => {
      for (let i = 0; i < 10; i++) await Promise.resolve();
    };
    try {
      await flush();
      const editor = shell.querySelector('input,textarea') as
        | HTMLInputElement
        | HTMLTextAreaElement;
      expect(editor).not.toBeNull();
      expect(shell.getAttribute('data-pui-style')).toBe('caller-owned w-full');
      expect(editor.getAttribute('data-pui-style')?.split(' ')).toEqual([
        'min-w-0',
        'grow',
        'px-3',
        'border',
        'w-full',
      ]);
      editor.value = 'editing';
      editor.focus();
      editor.setSelectionRange(1, 3);
      run.feedback.style.patch(tw('w-auto'));
      await flush();
      expect(shell.getAttribute('data-pui-style')).toBe('caller-owned');
      run.feedback.style.clearPatch();
      await flush();
      expect(shell.getAttribute('data-pui-style')).toBe('caller-owned w-full');
      setElementProps(shell, { wide: false, surfaceClassName: 'w-full' });
      await flush();
      expect(shell.getAttribute('data-pui-style')).toBe('caller-owned');
      expect(editor.classList.contains('w-full')).toBe(true);
      expect(shell.querySelector('input,textarea')).toBe(editor);
      expect(editor.value).toBe('editing');
      expect(document.activeElement).toBe(editor);
      expect([editor.selectionStart, editor.selectionEnd]).toEqual([1, 3]);
    } finally {
      shell.remove();
      await flush();
    }
    expect(shell.getAttribute('data-pui-style')).toBe('caller-owned');
  }
);
