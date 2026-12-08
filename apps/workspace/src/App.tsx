import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  createSpecWorkspace,
  diffSpecSnapshots,
  getSpecLifecycleReport,
  getSpecSnapshot,
} from '@proto.ui/spec-engine';
import { buildSpecGraph } from '@proto.ui/spec-graph';

import { WorkspaceView } from './components/WorkspaceView';
import { UI_TEXT } from './i18n';
import { getEntityIdFromLocation, writeEntityRoute } from './lib/routing';
import type { LoadState, Locale, SpecWorkspaceDataset } from './types';

export function App() {
  const [loadState, setLoadState] = useState<LoadState>({ status: 'loading' });
  const [locale, setLocale] = useState<Locale>('zh');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fromVersion, setFromVersion] = useState('0.1.0');
  const [toVersion, setToVersion] = useState('0.2.0');
  const t = UI_TEXT[locale];

  useEffect(() => {
    let active = true;

    fetch('/spec-workspace.json')
      .then((response) => {
        if (!response.ok) throw new Error(`Failed to load spec dataset: ${response.status}`);
        return response.json() as Promise<SpecWorkspaceDataset>;
      })
      .then((dataset) => {
        if (!active) return;

        setLoadState({ status: 'ready', dataset });
        setSelectedId(getEntityIdFromLocation(dataset.entities) ?? dataset.entities[0]?.id ?? null);
        setFromVersion(dataset.versions[0] ?? dataset.latestVersion);
        setToVersion(dataset.latestVersion);
      })
      .catch((error) => {
        if (!active) return;
        setLoadState({
          status: 'error',
          message: error instanceof Error ? error.message : String(error),
        });
      });

    return () => {
      active = false;
    };
  }, []);

  const dataset = loadState.status === 'ready' ? loadState.dataset : null;

  useEffect(() => {
    if (!dataset) return;

    const syncSelectedIdFromLocation = () => {
      const routeId = getEntityIdFromLocation(dataset.entities);
      if (routeId) {
        setSelectedId(routeId);
      } else if (window.location.hash === '' || window.location.hash === '#') {
        setSelectedId(dataset.entities[0]?.id ?? null);
      }
    };

    window.addEventListener('hashchange', syncSelectedIdFromLocation);
    window.addEventListener('popstate', syncSelectedIdFromLocation);

    return () => {
      window.removeEventListener('hashchange', syncSelectedIdFromLocation);
      window.removeEventListener('popstate', syncSelectedIdFromLocation);
    };
  }, [dataset]);

  const handleSelectEntity = useCallback((id: string) => {
    setSelectedId(id);
    writeEntityRoute(id);
  }, []);

  const workspace = useMemo(
    () => (dataset ? createSpecWorkspace(dataset.entities) : null),
    [dataset]
  );
  const snapshot = useMemo(
    () => (workspace ? getSpecSnapshot(workspace, toVersion) : null),
    [workspace, toVersion]
  );
  const fromSnapshot = useMemo(
    () => (workspace ? getSpecSnapshot(workspace, fromVersion) : null),
    [workspace, fromVersion]
  );
  const diff = useMemo(
    () => (fromSnapshot && snapshot ? diffSpecSnapshots(fromSnapshot, snapshot) : null),
    [fromSnapshot, snapshot]
  );
  const graph = useMemo(() => (snapshot ? buildSpecGraph(snapshot) : null), [snapshot]);
  const lifecycleReport = useMemo(() => {
    if (!dataset || !workspace) return null;
    if (dataset.catalogValid !== true || dataset.lifecyclePlans[toVersion] === null) return null;
    return getSpecLifecycleReport(workspace, toVersion, dataset.lifecyclePlans[toVersion]);
  }, [dataset, workspace, toVersion]);
  const snapshotEntityIds = useMemo<ReadonlySet<string>>(
    () => new Set(snapshot ? snapshot.entities.map((entity) => entity.id) : []),
    [snapshot]
  );
  const selectedEntity = useMemo(
    () =>
      snapshot
        ? (snapshot.entities.find((entity) => entity.id === selectedId) ??
          snapshot.entities[0] ??
          null)
        : null,
    [snapshot, selectedId]
  );

  if (loadState.status === 'loading') return <main className="status-page">{t.loading}</main>;
  if (loadState.status === 'error') return <main className="status-page">{loadState.message}</main>;
  if (!dataset || !snapshot || !diff || !graph) return null;

  return (
    <WorkspaceView
      dataset={dataset}
      snapshot={snapshot}
      snapshotEntityIds={snapshotEntityIds}
      diff={diff}
      graph={graph}
      lifecycleReport={lifecycleReport}
      selectedEntity={selectedEntity}
      selectedId={selectedEntity?.id ?? null}
      locale={locale}
      t={t}
      fromVersion={fromVersion}
      toVersion={toVersion}
      onSelectEntity={handleSelectEntity}
      onSelectLocale={setLocale}
      onSelectFromVersion={setFromVersion}
      onSelectToVersion={setToVersion}
    />
  );
}
