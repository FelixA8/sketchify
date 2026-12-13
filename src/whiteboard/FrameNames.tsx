import { useLayoutEffect, useRef } from 'react';
import { FORMULA_NAME_GAP, FORMULA_NAME_INSET, FORMULA_NAME_SIZE, isNumberBlock } from '../formulas';
import { HANDWRITING_FONT } from '../fonts';
import { rotatePoint, unrotatedBounds } from '../scene';
import { useBoard } from './context';
import { layerModel } from './layers';
import { referenceName } from './number-session';

export function FrameNames() {
  const { state: s, run } = useBoard(), input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (s.frameEditing) { input.current?.focus({ preventScroll: true }); input.current?.select(); }
  }, [s.frameEditing]);
  const { hidden, locked } = layerModel(s.elements, s.layers);
  return <>{s.elements.filter(element => !hidden.has(element.id)
    && (element.type === 'frame' || element.type === 'rectangle' && isNumberBlock(element)
      || element.type === 'table' && (!!s.editing?.formula || s.selected.has(element.id)))).map(shape => {
    const formula = shape.type === 'rectangle' || shape.type === 'table', editing = s.frameEditing === shape.id;
    const name = formula ? referenceName(shape) : shape.name || 'Frame';
    const box = unrotatedBounds(shape);
    const anchor = rotatePoint({ x: box.x + (formula ? FORMULA_NAME_INSET : 0), y: box.y }, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, shape.angle);
    const picking = formula && !!s.editing?.formula;
    const canEdit = !locked.has(shape.id);
    const interactive = !s.space && !s.gesture && (picking || s.tool === 'selection' && !s.editing?.formula && (formula || canEdit));
    const openMenu = (x: number, y: number) => run(a => {
      const rect = a.canvas.getBoundingClientRect();
      a.objects.openMenu(x, y, a.world(x - rect.left, y - rect.top), shape.id);
    });
    return <div key={shape.id} className="frame-name-anchor" style={{ left: anchor.x * s.zoom + s.pan.x, top: anchor.y * s.zoom + s.pan.y, transform: `rotate(${shape.angle}rad)` }}>
      <div className={formula ? 'frame-name-position rectangle-formula-name' : 'frame-name-position'} style={{
        bottom: FORMULA_NAME_GAP * s.zoom, fontSize: `max(var(--frame-name-min-font-size, 0px), ${(formula ? FORMULA_NAME_SIZE : 12) * s.zoom}px)`,
        opacity: shape.opacity / 100, ...(formula ? { fontFamily: HANDWRITING_FONT } : {}),
      }}>
        <button type="button" className="frame-name" aria-label={formula ? `${picking ? 'Reference' : 'Select component'}: ${name}` : `Rename frame: ${name}`}
          data-drag-shape={interactive && canEdit && !picking && !editing ? shape.id : undefined}
          data-formula-reference={picking || undefined} title={formula ? (picking ? 'Insert reference' : 'Component name') : 'Rename frame'} disabled={!formula && !canEdit}
          style={{ visibility: editing ? 'hidden' : undefined, color: 'var(--muted)', pointerEvents: interactive ? 'auto' : 'none' }}
          onPointerDown={event => { if (picking) event.preventDefault(); }}
          onContextMenu={event => { event.preventDefault(); if (interactive && !picking) openMenu(event.clientX, event.clientY); }}
          onKeyDown={event => {
            if (interactive && !picking && (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10')) {
              event.preventDefault();
              const rect = event.currentTarget.getBoundingClientRect();
              openMenu(rect.left, rect.bottom);
            }
          }}
          onClick={() => run(a => {
            if (picking && (isNumberBlock(shape) || shape.type === 'table')) a.numbers.pick(shape);
            else if (formula) { a.text.finish(); a.objects.select(shape.id); a.canvas.focus({ preventScroll: true }); }
            else a.editFrameName(shape.id);
          })}><span className="frame-name-text">{name}</span></button>
        {editing && <input ref={input} id="frame-name" className="frame-name-input" aria-label="Frame name"
          maxLength={100} defaultValue={name} autoComplete="off" spellCheck={false}
          onBlur={() => run(a => a.finishFrameName())}
          onKeyDown={event => {
            event.stopPropagation();
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter' || event.key === 'Escape') {
              event.preventDefault();
              run(a => { a.finishFrameName(event.key === 'Escape'); a.canvas.focus({ preventScroll: true }); });
            }
          }} />}
      </div>
    </div>;
  })}</>;
}
