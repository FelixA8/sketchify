import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { axisLimit, axisTracks, canMoveTrack, isTable, mergeRanges, offsets, tableWorldPoint, type Axis, type Table } from '../table';
import type { Point } from '../types';
import { useBoard } from './context';
import type { Controller } from './controller';
import { Icon } from './Icon';
import { layerModel } from './layers';
import { activeCells } from './table-session';

// Distance of the controls from the table edge, in screen pixels.
const OFFSET = 18;

/** Selects the whole row or column, unless the current multi-cell selection already includes it. */
function selectTrack(a: Controller, table: Table, axis: Axis, index: number) {
  const active = activeCells(a.state);
  if (active?.table.id === table.id) {
    const { top, bottom, left, right } = active.range;
    const includes = axis === 'row' ? index >= top && index <= bottom : index >= left && index <= right;
    if (includes && (top !== bottom || left !== right)) return;
  }
  const last = axisTracks(table.table, axis === 'row' ? 'column' : 'row').length - 1;
  a.tables.select(table, axis === 'row' ? { row: index, column: 0 } : { row: 0, column: index }, axis === 'row' ? { row: index, column: last } : { row: last, column: index });
}

export function TableControls() {
  const { state: s, run } = useBoard();
  const { locked, hidden } = layerModel(s.elements, s.layers);
  const usable = (id: string | undefined) => {
    const element = id ? s.elements.find(element => element.id === id) : undefined;
    return element && isTable(element) && !locked.has(id!) && !hidden.has(id!) ? element : undefined;
  };
  if (s.editing || s.preferences.zenMode || s.tool !== 'selection' || s.space || s.dialog || s.gesture && s.gesture.kind !== 'cells') return <TableMenu />;
  const selected = s.selected.size === 1 ? usable([...s.selected][0]) : undefined;
  const hover = s.tableHover, hovered = usable(hover?.tableId);
  const screen = (table: Table, local: Point): CSSProperties => {
    const point = tableWorldPoint(table, local);
    return { left: point.x * s.zoom + s.pan.x, top: point.y * s.zoom + s.pan.y };
  };
  const active = activeCells(s), away = OFFSET / s.zoom;
  const focus = active?.focus ?? (selected && hovered?.id === selected.id ? { row: hover!.row, column: hover!.column } : undefined);
  const openMenu = (axis: Axis, index: number, button: HTMLElement) => {
    const box = button.getBoundingClientRect();
    run(a => { selectTrack(a, selected!, axis, index); a.state.tableMenu = { axis, x: box.left, y: box.bottom + 4 }; });
  };
  const inserts = hovered && hover ? (['column', 'row'] as const).flatMap(axis => {
    const line = axis === 'column' ? hover.columnLine : hover.rowLine;
    if (line === null || axisTracks(hovered.table, axis).length >= axisLimit(axis)) return [];
    const at = offsets(axisTracks(hovered.table, axis))[line];
    const length = axis === 'column' ? hovered.height : hovered.width;
    return [<div key={`${axis}-line`} className="table-line" style={{ ...screen(hovered, axis === 'column' ? { x: at, y: 0 } : { x: 0, y: at }), width: axis === 'column' ? 2 : length * s.zoom, height: axis === 'column' ? length * s.zoom : 2, transform: `rotate(${hovered.angle}rad) translate(${axis === 'column' ? '-1px,0' : '0,-1px'})` }} />,
      <button key={axis} type="button" className="table-control insert" aria-label={`Insert ${axis} at position ${line + 1}`} title={`Insert ${axis}`}
        style={screen(hovered, axis === 'column' ? { x: at, y: -away } : { x: -away, y: at })}
        onClick={() => run(a => { a.tables.insert(hovered, axis, line); a.canvas.focus({ preventScroll: true }); })}><Icon name="plus" /></button>];
  }) : null;
  return <>
    {inserts}
    {selected && focus && focus.row < selected.table.rows.length && focus.column < selected.table.columns.length && (['column', 'row'] as const).map(axis => {
      const index = focus[axis], edges = offsets(axisTracks(selected.table, axis)), middle = (edges[index] + edges[index + 1]) / 2;
      return <button key={axis} type="button" className="table-control" aria-label={`${axis === 'row' ? 'Row' : 'Column'} ${index + 1} options`} aria-haspopup="menu" title={`${axis === 'row' ? 'Row' : 'Column'} options`}
        data-axis={axis} style={screen(selected, axis === 'column' ? { x: middle, y: -away } : { x: -away, y: middle })}
        onClick={event => openMenu(axis, index, event.currentTarget)}><Icon name="more" /></button>;
    })}
    {selected && <button type="button" className="table-control" data-drag-shape={selected.id} aria-label="Move table" title="Drag to move the table"
      style={{ ...screen(selected, { x: selected.width / 2 + 36 / s.zoom, y: selected.height + 32 / s.zoom }), cursor: 'move', touchAction: 'none' }}><Icon name="move" /></button>}
    <TableMenu />
  </>;
}

function TableMenu() {
  const { state: s, run } = useBoard(), menu = useRef<HTMLElement>(null);
  const active = s.tableMenu ? activeCells(s) : undefined;
  useLayoutEffect(() => {
    const element = menu.current;
    if (!s.tableMenu || !element) return;
    element.style.left = `${Math.max(8, Math.min(s.tableMenu.x, window.innerWidth - element.offsetWidth - 8))}px`;
    element.style.top = `${Math.max(8, Math.min(s.tableMenu.y, window.innerHeight - element.offsetHeight - 8))}px`;
    element.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  }, [s.tableMenu]);
  if (!s.tableMenu || !active) return null;
  const { table, range } = active, axis = s.tableMenu.axis, data = table.table;
  const [start, end] = axis === 'row' ? [range.top, range.bottom] : [range.left, range.right];
  const count = axisTracks(data, axis).length, many = end > start;
  const noun = axis, plural = `${axis}s`, before = axis === 'row' ? 'above' : 'left', after = axis === 'row' ? 'below' : 'right';
  const single = range.top === range.bottom && range.left === range.right;
  const merged = mergeRanges(data).some(merge => merge.top <= range.bottom && merge.bottom >= range.top && merge.left <= range.right && merge.right >= range.left);
  const groups: [string, boolean, (a: Controller) => void, boolean?][][] = [
    [
      ['Copy cells', true, a => { void a.objects.writeText(a.tables.copyText(), 'Cells copied.'); }],
      ['Clear cells', true, a => a.tables.clear()],
      ['Delete table', true, a => a.removeSelected(), true],
    ],
    [
      [`Delete ${many ? plural : noun}`, end - start + 1 < count, a => a.tables.remove(table, axis, start, end), true],
      [`Add ${noun} ${before}`, count < axisLimit(axis), a => { a.tables.insert(table, axis, start); }],
      [`Add ${noun} ${after}`, count < axisLimit(axis), a => { a.tables.insert(table, axis, end + 1); }],
    ],
    [
      [`Move ${noun} ${axis === 'row' ? 'up' : 'left'}`, !many && canMoveTrack(data, axis, start, -1), a => a.tables.moveTrack(table, axis, start, -1)],
      [`Move ${noun} ${axis === 'row' ? 'down' : 'right'}`, !many && canMoveTrack(data, axis, start, 1), a => a.tables.moveTrack(table, axis, start, 1)],
    ],
    [
      ['Size rows equally', data.rows.length > 1, a => a.tables.equalize(table, 'row')],
      ['Size columns equally', data.columns.length > 1, a => a.tables.equalize(table, 'column')],
      [`Size ${noun} to content`, !many, a => a.tables.fitContent(table, axis, start)],
    ],
    [
      ['Merge cells', !single, a => a.tables.merge()],
      ['Unmerge cells', merged, a => a.tables.unmerge()],
    ],
  ];
  return <section ref={menu} className="surface context-menu table-menu" role="menu" aria-label={`Table ${noun} actions`} onContextMenu={event => event.preventDefault()} onKeyDown={event => {
    if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); event.stopPropagation(); run(a => { a.state.tableMenu = null; a.canvas.focus({ preventScroll: true }); }); return; }
    const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'ArrowDown' ? (index + 1) % items.length : event.key === 'ArrowUp' ? (index - 1 + items.length) % items.length : event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault(); event.stopPropagation(); items[next]?.focus();
  }}>
    {groups.map((items, index) => <div role="none" key={items[0][0]}>{index > 0 && <hr role="separator" />}{items.map(([label, enabled, action, danger]) => <button key={label} type="button" role="menuitem" tabIndex={-1} className={`context-item${danger ? ' danger' : ''}`} disabled={!enabled}
      onClick={() => run(a => { a.state.tableMenu = null; action(a); a.canvas.focus({ preventScroll: true }); })}><span>{label}</span></button>)}</div>)}
  </section>;
}
