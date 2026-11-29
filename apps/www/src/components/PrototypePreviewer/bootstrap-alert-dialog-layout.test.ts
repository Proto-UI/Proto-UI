import { describe, expect, it } from 'vitest';
import demo from '../../content/docs/demo-duostrap-alert-dialog.demo';

describe('Bootstrap AlertDialog modal composition', () => {
  it('groups original Cancel and Action commands in the public family Footer', () => {
    const root = demo.root.children[0] as any;
    const content = root.children.find(
      (child: any) => child.prototypeId === 'duostrap-alert-dialog-content'
    );
    expect(content.children.map((child: any) => child.prototypeId)).toEqual([
      'duostrap-alert-dialog-title',
      'duostrap-alert-dialog-description',
      'duostrap-alert-dialog-footer',
    ]);
    expect(content.children[2].children.map((child: any) => child.prototypeId)).toEqual([
      'duostrap-alert-dialog-cancel',
      'duostrap-alert-dialog-action',
    ]);
  });
});
