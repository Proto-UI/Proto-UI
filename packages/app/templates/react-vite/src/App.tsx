import { useState } from 'react';
import { Toggle } from './generated/Toggle.ts';

export function App() {
  // The second Toggle is controlled: it asks for a change and the application decides.
  const [notify, setNotify] = useState(true);
  return (
    <main>
      <h1>Proto UI</h1>
      <label>
        Uncontrolled <Toggle defaultActive={false} />
      </label>
      <label>
        Controlled <Toggle active={notify} onActiveChange={({ active }) => setNotify(active)} />
      </label>
      <p>
        Edit <code>src/prototypes/toggle.proto.ts</code> and save. <code>pui dev</code> regenerates{' '}
        <code>src/generated/Toggle.ts</code> and the page updates.
      </p>
    </main>
  );
}
