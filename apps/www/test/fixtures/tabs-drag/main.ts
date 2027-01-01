import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { createReactAdapter } from '@proto.ui/adapter-react';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { tabsIndicator, tabsList, tabsRoot, tabsTrigger } from '@proto.ui/prototypes-base/tabs';

const params = new URLSearchParams(location.search);
const draggable = params.get('draggable') === 'true';
const off = params.get('off');
const host = document.querySelector<HTMLElement>('#app')!;
const values = ['a', 'b', 'c'];
const changes: string[] = [];
const onValueChange = (event: { value: string }) => changes.push(event.value);

if (params.get('runtime') === 'react') {
  const adapt = createReactAdapter(React);
  const [Root, List, Trigger, Mark] = [tabsRoot, tabsList, tabsTrigger, tabsIndicator].map(
    (prototype) => adapt(prototype as never) as React.ComponentType<Record<string, unknown>>
  );
  createRoot(host).render(
    React.createElement(
      Root!,
      { defaultValue: 'a', onValueChange },
      React.createElement(
        List!,
        { draggable },
        React.createElement(Mark!, { key: 'mark' }),
        ...values.map((value) =>
          React.createElement(Trigger!, { key: value, value, disabled: value === off }, value)
        )
      )
    )
  );
} else {
  const [Root, List, Trigger, Mark] = [tabsRoot, tabsList, tabsTrigger, tabsIndicator].map(
    (prototype) => AdaptToWebComponent(prototype as never)
  );
  const [root, list] = [new Root!(), new List!()];
  setElementProps(root, { defaultValue: 'a' });
  setElementProps(list, { draggable });
  root.addEventListener('valueChange', (event) =>
    onValueChange((event as CustomEvent<{ value: string }>).detail)
  );
  list.append(
    new Mark!(),
    ...values.map((value) => {
      const trigger = new Trigger!();
      setElementProps(trigger, { value, disabled: value === off });
      trigger.append(value);
      return trigger;
    })
  );
  root.append(list);
  host.append(root);
}

declare global {
  interface Window {
    tabsDrag: { changes: string[] };
  }
}
window.tabsDrag = { changes };
