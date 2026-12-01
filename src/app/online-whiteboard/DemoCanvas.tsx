'use client';

import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { CANVAS_BACKGROUNDS } from '../../appearance';
import { setConnectorRoute } from '../../connectors';
import { HANDWRITING_FONT } from '../../fonts';
import { createElement } from '../../scene';
import type { Element, Point } from '../../types';
import { drawElement } from '../../whiteboard/canvas';
import { Icon } from '../../whiteboard/Icon';
import styles from './landing.module.css';

const tools = [
  { id: 'freedraw', label: 'Pen' },
  { id: 'rectangle', label: 'Rectangle' },
  { id: 'arrow', label: 'Arrow' },
] as const;
type DemoTool = (typeof tools)[number]['id'];
type Draft = { element: Element; start: Point; pointerId: number | null };

const keyboardDirections: Partial<Record<string, Point>> = {
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
};

function sampleFlowchart() {
  const accent = '#5753c9';
  const elements: Element[] = [];
  const heading = createElement('text', -256, -118, { fontFamily: 1, fontSize: 42, seed: 17 });
  elements.push({ ...heading, text: 'From draft to release' });
  for (const [index, label] of ['Draft', 'Review', 'Publish'].entries()) {
    const x = -256 + index * 188;
    const strokeColor = index === 1 ? accent : '#1b1b1f';
    const shape = createElement('rectangle', x, -57, {
      seed: 142 + index, strokeColor, backgroundColor: index === 1 ? '#e8e5ff' : '#f1f0f7',
      fillStyle: 'solid', roundness: { type: 3, value: 13 },
    });
    const text = createElement('text', x, -39, { fontFamily: 1, fontSize: 35, textAlign: 'center', seed: 741 });
    elements.push({ ...shape, width: 136, height: 76 }, { ...text, text: label, textWidth: 136 });
    if (index < 2) {
      const arrow = { ...createElement('arrow', x + 144, -20, { strokeColor: accent, seed: 142 }), endArrowhead: 'arrow' };
      setConnectorRoute(arrow, [{ x: x + 144, y: -20 }, { x: x + 181, y: -20 }]);
      elements.push(arrow);
    }
  }
  return elements;
}

function camera(canvas: HTMLCanvasElement) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  return { width, height, zoom: Math.min(1.4, Math.max(1, width - 34) / 512), x: width / 2, y: height / 2 };
}

function pointerPoint(event: PointerEvent<HTMLCanvasElement>) {
  const canvas = event.currentTarget;
  const rect = canvas.getBoundingClientRect();
  const view = camera(canvas);
  return { x: (event.clientX - rect.left - view.x) / view.zoom, y: (event.clientY - rect.top - view.y) / view.zoom };
}

function updateDraft({ element, start }: Draft, point: Point) {
  if (element.type === 'rectangle') {
    element.x = Math.min(start.x, point.x);
    element.y = Math.min(start.y, point.y);
    element.width = Math.abs(start.x - point.x);
    element.height = Math.abs(start.y - point.y);
  } else if (element.type === 'arrow') {
    setConnectorRoute(element, [start, point]);
  } else {
    const next = [point.x - start.x, point.y - start.y];
    const last = element.points.at(-1)!;
    if (Math.hypot(next[0] - last[0], next[1] - last[1]) >= 1) element.points.push(next);
  }
}

export function DemoCanvas({ children }: { children: ReactNode }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [sample] = useState(sampleFlowchart);
  const strokes = useRef<Element[]>([]);
  const draft = useRef<Draft | null>(null);
  const cursor = useRef<Point | null>(null);
  const frame = useRef<number | null>(null);
  const [tool, setTool] = useState<DemoTool | null>(null);
  const [hasStrokes, setHasStrokes] = useState(false);

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const view = camera(canvas);
    const dpr = window.devicePixelRatio || 1;
    const width = Math.round(view.width * dpr);
    const height = Math.round(view.height * dpr);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.setTransform(view.zoom * dpr, 0, 0, view.zoom * dpr, view.x * dpr, view.y * dpr);
    const theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
    const appearance = { theme, background: CANVAS_BACKGROUNDS[0][theme] } as const;
    for (const element of sample) drawElement(element, ctx, appearance);
    for (const element of strokes.current) drawElement(element, ctx, appearance);
    if (draft.current) drawElement(draft.current.element, ctx, appearance);
    if (cursor.current) {
      ctx.strokeStyle = theme === 'dark' ? '#b4afff' : '#5753c9';
      ctx.lineWidth = 2 / view.zoom;
      ctx.beginPath();
      ctx.arc(cursor.current.x, cursor.current.y, 5 / view.zoom, 0, Math.PI * 2);
      ctx.stroke();
    }
    canvas.dataset.ready ??= 'true';
  }, [sample]);

  function schedulePaint() {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => { frame.current = null; paint(); });
  }

  useLayoutEffect(() => {
    const canvas = canvasRef.current!;
    const resize = new ResizeObserver(paint);
    const theme = new MutationObserver(paint);
    resize.observe(canvas);
    theme.observe(document.documentElement, { attributeFilter: ['class'] });
    let mounted = true;
    void document.fonts.load(`35px ${HANDWRITING_FONT}`).then(() => { if (mounted) paint(); }).catch(() => {});
    paint();
    return () => {
      mounted = false;
      resize.disconnect();
      theme.disconnect();
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, [paint]);

  function startStroke(tool: DemoTool, start: Point, pointerId: number | null) {
    const element = createElement(tool, start.x, start.y, {
      strokeColor: '#5753c9', roundness: { type: 3, value: 13 },
    });
    if (tool === 'freedraw') element.points = [[0, 0], [.1, 0]];
    if (tool === 'arrow') element.endArrowhead = 'arrow';
    draft.current = { element, start, pointerId };
    schedulePaint();
  }

  function finishStroke() {
    if (!draft.current) return;
    const { element } = draft.current;
    draft.current = null;
    const largeEnough = element.type === 'rectangle' ? Math.min(element.width, element.height) >= 3
      : Math.hypot(element.width, element.height) >= 3;
    if (element.type === 'freedraw' || largeEnough) {
      strokes.current.push(element);
      setHasStrokes(true);
    }
    schedulePaint();
  }

  function clearStrokes(reset: boolean) {
    draft.current = null;
    if (reset) strokes.current.length = 0;
    else strokes.current.pop();
    setHasStrokes(strokes.current.length > 0);
    schedulePaint();
  }

  function cancelDraft() {
    draft.current = null;
    cursor.current = null;
    schedulePaint();
  }

  function onKeyDown(event: KeyboardEvent<HTMLCanvasElement>) {
    if (!tool) return;
    if (event.key === 'Escape') {
      cancelDraft();
      return;
    }
    if (draft.current?.pointerId != null) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (draft.current) cancelDraft();
      else clearStrokes(false);
      return;
    }
    const direction = keyboardDirections[event.key];
    if (!direction && event.key !== ' ') return;
    event.preventDefault();
    cursor.current ??= { x: -75, y: 76 };
    if (direction) {
      const view = camera(event.currentTarget);
      const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(value, limit));
      cursor.current = {
        x: clamp(cursor.current.x + direction.x * 12 / view.zoom, (view.x - 8) / view.zoom),
        y: clamp(cursor.current.y + direction.y * 12 / view.zoom, (view.y - 8) / view.zoom),
      };
      if (draft.current) updateDraft(draft.current, cursor.current);
    } else if (!event.repeat) {
      if (draft.current) finishStroke();
      else startStroke(tool, cursor.current, null);
    }
    schedulePaint();
  }

  return (
    <figure className={styles.preview} aria-label="Sketchify canvas preview">
      <div className={styles.previewBar}>
        <div className={styles.demoTools} role="group" aria-label="Drawing tools">
          {tools.map(({ id, label }) => (
            <button key={id} type="button" aria-label={label} title={label} aria-pressed={tool === id} onClick={() => {
              setTool(id);
              canvasRef.current?.focus({ preventScroll: true });
            }}>
              <Icon name={id} /><span>{label}</span>
            </button>
          ))}
          <button type="button" aria-label="Scroll page" title="Scroll page" aria-pressed={tool === null} onClick={() => {
            setTool(null);
            cancelDraft();
          }}>
            <Icon name="hand" /><span>Scroll page</span>
          </button>
        </div>
        <div className={styles.demoActions} role="group" aria-label="Demo actions">
          <button type="button" aria-label="Undo" title="Undo" disabled={!hasStrokes} onClick={() => clearStrokes(false)}>
            <Icon name="undo" /><span>Undo</span>
          </button>
          <button type="button" aria-label="Reset demo" title="Reset demo" disabled={!hasStrokes} onClick={() => clearStrokes(true)}>
            <Icon name="trash" /><span>Reset</span>
          </button>
        </div>
      </div>
      <div className={styles.previewFrame}>
        <canvas
          ref={canvasRef}
          className={styles.demoCanvas}
          data-drawing={tool !== null}
          tabIndex={0}
          aria-label="Demo canvas"
          aria-describedby="demo-instructions"
          onPointerDown={event => {
            if (!tool || event.button !== 0 || !event.isPrimary || draft.current?.pointerId != null) return;
            event.currentTarget.focus({ preventScroll: true });
            event.currentTarget.setPointerCapture(event.pointerId);
            cursor.current = null;
            startStroke(tool, pointerPoint(event), event.pointerId);
          }}
          onPointerMove={event => {
            if (draft.current?.pointerId !== event.pointerId) return;
            updateDraft(draft.current, pointerPoint(event));
            schedulePaint();
          }}
          onPointerUp={event => {
            if (draft.current?.pointerId !== event.pointerId) return;
            updateDraft(draft.current, pointerPoint(event));
            finishStroke();
          }}
          onLostPointerCapture={event => {
            if (draft.current?.pointerId === event.pointerId) cancelDraft();
          }}
          onKeyDown={onKeyDown}
          onBlur={cancelDraft}
        />
        <div className={styles.demoFallback}>{children}</div>
      </div>
      <figcaption id="demo-instructions">
        <span className={styles.demoCaption}>
          {tool ? 'Draw over the sample. Demo edits are temporary.' : 'Choose a drawing tool to try the canvas.'}
        </span>
        <span className={styles.fallbackCaption}>A release workflow drawn in Sketchify</span>
        <span className={styles.visuallyHidden}> The sample shows Draft, Review, and Publish. Use the arrow keys to move the drawing cursor. Press Space to start and finish, or Escape to cancel a stroke.</span>
      </figcaption>
    </figure>
  );
}
