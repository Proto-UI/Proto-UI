import {
  asAccessible,
  type AccessibleRoleValue,
  type AnatomyFamily,
  type Definition,
  type Option,
  type ReadHandle,
} from '@proto.ui/core/authoring';
import type { DialogContextValue } from './shared';

export function setupContentAccessibility<
  R extends { root: {}; title: {}; description: {}; content: {} },
>(
  def: Definition,
  family: AnatomyFamily<R>,
  owner: ReadHandle<Option<DialogContextValue>>,
  contentId: (rootId: string) => string,
  missingDescription: string
) {
  const hasTitle = def.state.define<boolean>('hasTitle', { initialize: () => false });
  const hasDescription = def.state.define<boolean>('hasDescription', { initialize: () => false });
  const mounted = def.state.define<boolean>('contentMounted', { initialize: () => false });
  def.anatomy.subscribeParts(family, 'title', (run, parts) => run.set(hasTitle, parts.length > 0));
  def.anatomy.subscribeParts(family, 'description', (run, parts) =>
    run.set(hasDescription, parts.length > 0)
  );
  def.lifecycle.onMounted(
    def.action('attachContent', (run) => {
      // 组合宿主可以只提供 Context，没有对应的 Anatomy Root。
      const hasPart = (role: 'title' | 'description') => {
        try {
          return run.anatomy.order.partsOf(family, role).length > 0;
        } catch (error) {
          if ((error as { code?: string })?.code === 'ANATOMY_CLAIM_INVALID') return false;
          throw error;
        }
      };
      if (run.get(owner).kind === 'some') {
        run.set(hasTitle, hasPart('title'));
        run.set(hasDescription, hasPart('description'));
      }
      run.set(mounted, true);
    })
  );
  def.lifecycle.onUnmounted(def.action('detachContent', (run) => run.set(mounted, false)));
  const alert = def.derive<boolean>('alert', (read) => {
    const root = read.get(owner);
    return root.kind === 'some' && root.value.alert;
  });
  const missing = def.derive<boolean>(
    'missingDescription',
    (read) => read.get(mounted) && read.get(alert) && !read.get(hasDescription)
  );
  def.observe(
    missing,
    def.action('checkDescription', (run) => {
      if (run.get(missing)) console.warn(missingDescription);
    })
  );
  const accessible = asAccessible();
  accessible.id(
    def.derive<string>('contentId', (read) => {
      const root = read.get(owner);
      return root.kind === 'some' ? contentId(root.value.rootId) : '';
    })
  );
  accessible.role(
    def.derive<AccessibleRoleValue>('contentRole', (read) =>
      read.get(alert) ? 'alertdialog' : 'dialog'
    )
  );
  accessible.name(
    def.derive<string>('accessibleLabel', (read) => {
      const root = read.get(owner);
      return root.kind === 'some' && !read.get(hasTitle) ? root.value.a11yLabel : '';
    })
  );
  accessible.state(
    'modal',
    def.derive<boolean>('modal', () => true)
  );
  accessible.relation('labelledBy', {
    target: { kind: 'part', family, role: 'title', key: 'title' },
  });
  accessible.relation('describedBy', {
    target: { kind: 'part', family, role: 'description', key: 'description' },
  });
}
