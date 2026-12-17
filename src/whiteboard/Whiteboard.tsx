'use client';
import Link from 'next/link';
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { openDrawing, requestedDrawing, type DrawingSession } from '../dashboard/session';
import { createStore, initialState } from './store';
import { Controller } from './controller';
import { mountCanvas } from './canvas';
import { BoardContext, useBoard } from './context';
import { Chrome } from './Chrome';
import { Properties } from './Properties';
import { Menu } from './Panels';
import { Dialog } from './Dialog';
import { TextFormatting } from './TextFormatting';
import { ContextMenu } from './ContextMenu';
import { CanvasOverview } from './CanvasOverview';
import { FrameNames } from './FrameNames';
import { applyAppearance } from '../appearance';
import { projectNameLabel } from './project-name';
import { Workspace } from './Workspace';
import { FormulaSuggestions } from './NumberEditor';
import { TableControls } from './TableControls';
function Surface() {
  const { state: s } = useBoard();
  const cursor = s.gesture?.kind === 'pan' || s.gesture?.kind === 'rotate' ? 'grabbing' : s.space || s.tool === 'hand' ? 'grab' : s.tool === 'selection' ? s.cursor || 'default' : s.tool === 'text' ? 'text' : s.tool === 'eraser' ? 'cell' : 'crosshair';
  useLayoutEffect(() => {
    if (!s.restored) return;
    applyAppearance(s.theme, s.background);
    document.title = `${projectNameLabel(s.name)} | Local whiteboard`;
    const root = document.documentElement;
    for (const name of root.getAttributeNames()) if (name.startsWith('data-startup')) root.removeAttribute(name);
  }, [s.restored, s.theme, s.background, s.name]);
  return <>
    <canvas id="canvas" tabIndex={0} style={{ cursor }} aria-label="Drawing canvas. Choose a drawing tool, then drag. Press question mark for keyboard shortcuts." />
    <div id="connector-center-hint" aria-hidden="true" hidden={!s.connectorHint || !s.preferences.arrowBinding} style={s.connectorHint ? { left: s.connectorHint.x * s.zoom + s.pan.x, top: s.connectorHint.y * s.zoom + s.pan.y } : undefined} />
    <FrameNames /><TableControls /><Chrome /><Properties /><Menu /><CanvasOverview /><Workspace /><TextFormatting /><ContextMenu /><FormulaSuggestions /><Dialog />
    <div id="toast" className={`toast${s.toast?.error ? ' error' : ''}`} role="status" aria-live="polite" hidden={!s.toast}>{s.toast?.message}</div>
    <input id="open-file" type="file" accept=".sketchify,.excalidraw,.json,application/json" hidden />
  </>;
}
export default function Whiteboard() {
  const [store] = useState(() => createStore(initialState()));
  const controller = useRef<Controller | null>(null), root = useRef<HTMLElement>(null);
  const [failure, setFailure] = useState('');
  useLayoutEffect(() => {
    let cancelled = false;
    let disposeCanvas: (() => void) | undefined;
    function mount(session?: DrawingSession) {
      if (cancelled) return;
      const app = new Controller(store, root.current!, session);
      controller.current = app;
      app.mount();
      disposeCanvas = mountCanvas(app.canvas, store);
      root.current!.inert = false;
      root.current!.style.visibility = '';
    }
    const id = requestedDrawing();
    if (id) {
      root.current!.inert = true;
      root.current!.style.visibility = 'hidden';
      void openDrawing(id).then(mount).catch(error => {
        if (!cancelled) setFailure(error instanceof Error ? error.message : 'Could not open this project.');
      });
    } else mount();
    return () => {
      cancelled = true;
      disposeCanvas?.();
      controller.current?.dispose();
      controller.current = null;
    };
  }, [store]);
  if (failure) return <main style={{ padding: 32 }}>
    <p role="alert">{failure}</p>
    <Link href="/app">Project dashboard</Link>
  </main>;
  return <BoardContext.Provider value={{ store, controller }}><BoardRoot root={root}><Surface /></BoardRoot></BoardContext.Provider>;
}
function BoardRoot({ root, children }: { root: React.RefObject<HTMLElement | null>; children: React.ReactNode }) {
  const { state: s } = useBoard();
  const style = s.sidebarWidth !== null ? { '--workspace-width': `${s.sidebarWidth}px` } as CSSProperties : undefined;
  return <main ref={root} id="app" data-panel-size={s.iconTextSize} aria-label="Sketchify whiteboard" style={style}>{children}</main>;
}
