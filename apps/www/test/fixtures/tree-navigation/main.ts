import type { ProtoAdapterExposes } from '@proto.ui/adapter-base';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import type { Prototype } from '@proto.ui/core';
import {
  treeItem,
  treeRoot,
  type TreeItemExposes,
  type TreeRootExposes,
} from '@proto.ui/prototypes-base/tree';
import { activationSnapshot } from './activation-snapshot';

const disabledParent = new URLSearchParams(location.search).get('parent') !== 'enabled';
const Root = AdaptToWebComponent(treeRoot);
const Item = AdaptToWebComponent(treeItem);
const root = new Root();
const parent = new Item();
const child = new Item();
parent.id = 'parent';
child.id = 'child';
parent.textContent = 'Parent';
child.textContent = 'Child';
setElementProps(root, { expandedKeys: ['p'], a11yLabel: 'Navigation test' });
setElementProps(parent, { nodeKey: 'p', disabled: disabledParent });
setElementProps(child, { nodeKey: 'c', parentKey: 'p' });
type Exposes<T extends object> = ProtoAdapterExposes<Prototype<{}, T>>;
const itemFacts = (item: InstanceType<typeof Item>) =>
  item.getExposes() as Exposes<TreeItemExposes>;
const rootFacts = () => root.getExposes() as Exposes<TreeRootExposes>;
const changes: string[] = [];
root.addEventListener('valueChange', (event) => {
  changes.push((event as CustomEvent<{ value: string }>).detail.value);
});
root.append(parent, child);
document.querySelector('#app')!.append(root);
document.querySelector('#scenario')!.textContent =
  `WC / controlled expansion / ${disabledParent ? 'disabled' : 'enabled'} parent`;
void activationSnapshot().then((snapshot) => {
  (window as any).treeNavigation = {
    read() {
      const items = [parent, child].map((item) => ({
        id: item.id,
        focused: document.activeElement === item,
        focusFact: itemFacts(item).focused.get(),
        tabIndex: item.tabIndex,
        disabled: itemFacts(item).disabled.get(),
        hidden: itemFacts(item).hidden.get(),
        selected: item.getAttribute('aria-selected'),
      }));
      return {
        value: rootFacts().value.get(),
        expandedKeys: rootFacts().getExpandedKeys(),
        changes: [...changes],
        items,
        tabEntries: items
          .filter((item) => item.tabIndex >= 0 && !item.disabled && !item.hidden)
          .map((item) => item.id),
        portableDeclaration: snapshot,
      };
    },
  };
  document.body.dataset.ready = 'true';
});
