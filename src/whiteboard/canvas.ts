import { isNumberBlock, formulaOwner } from '../formulas';
import { formulaNameArtwork } from '../number-blocks';
import { sceneBounds, unrotatedBounds, rotatePoint } from '../scene';
import { font, layout } from '../text';
import { renderPaths } from '../strokes';
import type { Box, Element, Point } from '../types';
import type { State, Store } from './store';
import { imageRecord, subscribeImages } from '../images';
import { arrowType, bindingKeys, connectorPoints, isConnector } from '../connectors';
import { selectionGroup } from './groups';
import { layerModel, visibleElements } from './layers';
import { noteDate } from '../notes';
import { GRID_MAJOR_INTERVAL, GRID_SIZE } from '../grid';
import { cellRange, indexOfKey, isTable, parseCellId, rangeBox, type CellRange, type Table } from '../table';
import { activeCells } from './table-session';
type SelectionHandle = Point & { key: string; pointIndex?: number };

export const selectedElements = (state: State) => visibleElements(state.elements, state.layers).filter(e => state.selected.has(e.id));
export const screenToWorld = (state: State, x: number, y: number): Point => ({ x: (x - state.pan.x) / state.zoom, y: (y - state.pan.y) / state.zoom });
export const ink = (state: State, color: string) => state.theme === 'dark' && ['#1b1b1f', '#1e1e1e', '#000000'].includes(color) ? '#eeeeef' : color;
export function handleLocations(box: Box, text = false, note = false) {
  return [{ key: 'nw', x: box.x, y: box.y }, { key: 'ne', x: box.x + box.width, y: box.y }, { key: 'se', x: box.x + box.width, y: box.y + box.height }, { key: 'sw', x: box.x, y: box.y + box.height }, ...(text || note ? [{ key: 'w', x: box.x, y: box.y + box.height / 2 }, { key: 'e', x: box.x + box.width, y: box.y + box.height / 2 }] : []), ...(note ? [{ key: 'n', x: box.x + box.width / 2, y: box.y }, { key: 's', x: box.x + box.width / 2, y: box.y + box.height }] : [])];
}
export function pickHandle(state: State, p: Point): SelectionHandle | undefined {
  const selected = selectedElements(state);
  if (!selected.length || selected.some(element => layerModel(state.elements, state.layers).locked.has(element.id))) return;
  const tolerance = 9 / state.zoom;
  const handle = selectionHandles(state)
    .map(handle => ({ handle, distance: Math.hypot(handle.x - p.x, handle.y - p.y) }))
    .filter(candidate => candidate.distance < tolerance).sort((a, b) => a.distance - b.distance || Number(b.handle.key.endsWith('Binding')) - Number(a.handle.key.endsWith('Binding')))[0]?.handle;
  if (handle) return handle;
  if (selected.length === 1 && isConnector(selected[0])) return;
  const { box, angle } = selectionGeometry(state);
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const local = rotatePoint(p, center, -angle);
  const pad = selectionPadding(state, selected);
  const edgeTolerance = pad && (selected.length > 1 || selected[0].type === 'frame') ? pad : tolerance;
  const horizontal = local.x >= box.x - pad && local.x <= box.x + box.width + pad;
  const vertical = local.y >= box.y - pad && local.y <= box.y + box.height + pad;
  const sides = [
    { key: 'w', x: box.x, y: center.y, distance: vertical ? Math.abs(local.x - (box.x - pad)) : Infinity },
    { key: 'e', x: box.x + box.width, y: center.y, distance: vertical ? Math.abs(local.x - (box.x + box.width + pad)) : Infinity },
  ];
  if (!selected.every(element => element.type === 'text')) sides.push(
    { key: 'n', x: center.x, y: box.y, distance: horizontal ? Math.abs(local.y - (box.y - pad)) : Infinity },
    { key: 's', x: center.x, y: box.y + box.height, distance: horizontal ? Math.abs(local.y - (box.y + box.height + pad)) : Infinity },
  );
  const side = sides.sort((a, b) => a.distance - b.distance)[0];
  if (side.distance < edgeTolerance) return { key: side.key, ...rotatePoint(side, center, angle) };
}
function selectionPadding(state: State, selected: Element[]) {
  return (selected.length === 1 && selected[0].type === 'image') || selected.every(element => element.type === 'text') ? 0 : 5 / state.zoom;
}
const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
export function selectionHandles(state: State): SelectionHandle[] {
  const selected = selectedElements(state);
  if (!selected.length) return [];
  if (selected.length === 1 && selected[0].type === 'arrow') {
    const arrow = selected[0], points = connectorPoints(arrow);
    if (points.length < 2) return [];
    const segment = Math.floor((points.length - 2) / 2);
    const middle = arrowType(arrow) === 'right-angle' ? [{ key: 'midpoint', pointIndex: segment, ...midpoint(points[segment], points[segment + 1]) }]
      : points.length === 2 ? [{ key: 'midpoint', pointIndex: 1, ...midpoint(points[0], points[1]) }]
      : points.slice(1, -1).map((point, i) => ({ key: 'bend', pointIndex: i + 1, ...point }));
    return [
      { key: 'startBinding', ...points[0] },
      ...middle,
      { key: 'endBinding', ...points.at(-1)! },
      ...(() => {
        const { box, angle } = selectionGeometry(state), center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        return [{ key: 'rotate', ...rotatePoint({ x: center.x, y: box.y - 32 / state.zoom }, center, angle) }];
      })(),
    ];
  }
  const { box: b, angle } = selectionGeometry(state), center = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const primary = selected.filter(element => !element.containerId || !state.selected.has(element.containerId));
  const handles = [...handleLocations(b, selected.length === 1 && selected[0].type === 'text', primary.length === 1 && primary[0].type === 'stickynote'), // Below a table, so it does not cover the column controls.
    { key: 'rotate', x: center.x, y: primary.length === 1 && primary[0].type === 'table' ? b.y + b.height + 32 / state.zoom : b.y - 32 / state.zoom }].map(handle => ({ ...handle, ...rotatePoint(handle, center, angle) }));
  if (selected.length === 1 && isConnector(selected[0])) {
    const points = connectorPoints(selected[0]);
    if (points.length > 1) handles.push({ key: 'startBinding', ...points[0] }, { key: 'endBinding', ...points.at(-1)! });
  }
  return handles;
}
export function selectionGeometry(state: State) {
  const all = selectedElements(state), selected = all.filter(element => !element.containerId || !state.selected.has(element.containerId) || !all.some(parent => parent.id === element.containerId && parent.type === 'stickynote'));
  if (selected.length === 1) return { box: unrotatedBounds(selected[0]), angle: selected[0].angle };
  if (state.gesture?.kind === 'rotate') return { box: state.gesture.box, angle: state.gesture.delta };
  return { box: sceneBounds(selected), angle: 0 };
}
function drawSelectionBox(ctx: CanvasRenderingContext2D, box: Box, angle: number, pad: number, dash: number[] = []) {
  ctx.save();
  if (angle) { ctx.translate(box.x + box.width / 2, box.y + box.height / 2); ctx.rotate(angle); ctx.translate(-box.x - box.width / 2, -box.y - box.height / 2); }
  ctx.setLineDash(dash); ctx.strokeRect(box.x - pad, box.y - pad, box.width + pad * 2, box.height + pad * 2); ctx.restore();
}
function cellRect(table: Table, range: CellRange): Box {
  const box = rangeBox(table.table, range), center = { x: table.x + table.width / 2, y: table.y + table.height / 2 };
  const middle = rotatePoint({ x: table.x + box.x + box.width / 2, y: table.y + box.y + box.height / 2 }, center, table.angle);
  return { x: middle.x - box.width / 2, y: middle.y - box.height / 2, width: box.width, height: box.height };
}
/** The box of a referenced cell or range, for highlighting formula inputs. */
function referenceBox(elements: Element[], targetId: string, endId?: string) {
  const from = parseCellId(targetId), table = from && elements.find(element => element.id === from.tableId);
  if (!table || !isTable(table)) return;
  const data = table.table, last = endId ? parseCellId(endId) : from;
  const position = (id: typeof from, row: number) => id!.rowId === '*' ? { row, column: data.columns.findIndex(track => track.id === id!.columnId) } : indexOfKey(data, id!.key);
  const a = position(from, 0), b = last && position(last, data.rows.length - 1);
  if (!a || !b || a.column < 0 || b.column < 0) return;
  return { box: cellRect(table, cellRange(data, a, b)), angle: table.angle };
}
function individualSelectionBoxes(state: State, selected: Element[]) {
  const groups = new Set<string>(), boxes: { box: Box; angle: number; pad: number }[] = [];
  for (const element of selected) {
    if (element.containerId && state.selected.has(element.containerId) || element.frameId && state.selected.has(element.frameId)) continue;
    const group = selectionGroup(element, state.editingGroup);
    if (group) {
      if (groups.has(group)) continue;
      groups.add(group);
      boxes.push({ box: sceneBounds(selected.filter(member => member.groupIds.includes(group))), angle: 0, pad: 5 / state.zoom });
    } else boxes.push({ box: unrotatedBounds(element), angle: element.angle, pad: ['image', 'text'].includes(element.type) ? 0 : 5 / state.zoom });
  }
  return boxes;
}
export function measureText(element: Element, ctx: CanvasRenderingContext2D) {
  const measured = layout(element, ctx);
  if (element.angle && (element.width !== measured.width || element.height !== measured.contentHeight)) {
    const old = unrotatedBounds(element), center = { x: old.x + old.width / 2, y: old.y + old.height / 2 };
    const anchor = rotatePoint({ x: old.x, y: old.y }, center, element.angle);
    const offset = rotatePoint({ x: -measured.width / 2, y: -measured.contentHeight / 2 }, { x: 0, y: 0 }, element.angle);
    element.x = anchor.x - offset.x - measured.width / 2; element.y = anchor.y - offset.y - measured.contentHeight / 2;
  }
  element.width = measured.width; element.height = measured.contentHeight;
}
export function drawElement(element: Element, target: CanvasRenderingContext2D, state: State, dark = true, frameName = true) {
  if (frameName && element.type === 'rectangle' && isNumberBlock(element)) {
    drawElement(formulaNameArtwork(element, target, dark && state.theme === 'dark'), target, state, dark, false);
  }
  target.save(); target.globalAlpha = element.opacity / 100; target.lineWidth = element.strokeWidth;
  target.lineJoin = 'round'; target.lineCap = 'round'; target.strokeStyle = dark ? ink(state, element.strokeColor) : element.strokeColor;
  const local = unrotatedBounds(element);
  if (element.angle) { target.translate(local.x + local.width / 2, local.y + local.height / 2); target.rotate(element.angle); target.translate(-local.x - local.width / 2, -local.y - local.height / 2); }
  if (element.type === 'image') {
    const b = unrotatedBounds(element), record = element.imageData ? imageRecord(element.imageData) : null;
    if (record?.ready) {
      const [sx, sy] = element.scale ?? [1, 1];
      target.translate(b.x + (sx < 0 ? b.width : 0), b.y + (sy < 0 ? b.height : 0)); target.scale(sx, sy);
      target.drawImage(record.image, 0, 0, b.width, b.height);
    } else {
      target.fillStyle = state.theme === 'dark' ? '#34343e' : '#f1f0f7'; target.fillRect(b.x, b.y, b.width, b.height);
      target.fillStyle = state.theme === 'dark' ? '#b0afbd' : '#62626f'; target.font = '12px sans-serif';
      target.fillText(record?.failed || !record ? 'Image unavailable' : 'Loading image…', b.x + 8, b.y + 20, Math.max(1, b.width - 16));
    }
  } else if (element.type === 'text') {
    target.textBaseline = 'top';
    for (const run of layout(element, target).segments) {
      target.font = font(element, run);
      const color = run.link ? dark && state.theme === 'dark' ? '#74c0fc' : '#1971c2' : dark ? ink(state, element.strokeColor) : element.strokeColor;
      target.fillStyle = color; target.fillText(run.text, element.x + run.x, element.y + run.y);
      if (run.underline || run.link) {
        target.strokeStyle = color; target.lineWidth = Math.max(1, element.fontSize / 16); target.setLineDash([]);
        target.beginPath(); target.moveTo(element.x + run.x, element.y + run.y + element.fontSize * 1.05);
        target.lineTo(element.x + run.x + run.width, element.y + run.y + element.fontSize * 1.05); target.stroke();
      }
    }
  } else {
    const box = unrotatedBounds(element), linear = ['line', 'arrow', 'freedraw'].includes(element.type);
    target.translate(linear ? element.x : box.x, linear ? element.y : box.y);
    for (const descriptor of renderPaths(element, dark && state.theme === 'dark', state.background)) {
      const path = new Path2D(descriptor.d); target.setLineDash(descriptor.dash);
      if (descriptor.fill !== 'none') { target.fillStyle = descriptor.fill!; target.fill(path, descriptor.fillRule); }
      if (descriptor.stroke !== 'none') { target.strokeStyle = descriptor.stroke; target.lineWidth = descriptor.strokeWidth; target.stroke(path); }
    }
    if (element.type === 'stickynote') {
      target.fillStyle = dark ? ink(state, element.strokeColor) : element.strokeColor;
      target.font = '12px Helvetica, Arial, sans-serif'; target.textBaseline = 'alphabetic'; target.textAlign = 'right';
      target.fillText(noteDate(element), box.width - 16, box.height - 14, Math.max(1, box.width - 32));
    }
    if (element.type === 'frame' && frameName) {
      target.fillStyle = dark ? ink(state, element.strokeColor) : element.strokeColor; target.font = '12px sans-serif'; target.textBaseline = 'bottom';
      target.fillText(element.name || 'Frame', 0, -5);
    }
  }
  target.restore();
}
function drawGrid(ctx: CanvasRenderingContext2D, state: State, width: number, height: number, dpr: number) {
  const { pan, zoom, theme } = state;
  const cell = GRID_SIZE * zoom, majorCell = cell * GRID_MAJOR_INTERVAL;
  const startX = pan.x % majorCell - majorCell, startY = pan.y % majorCell - majorCell;
  ctx.save();
  for (const major of [false, true]) {
    if (!major && cell < 10) continue;
    const pixels = Math.min(1, zoom * (major ? 4 : 1)) * dpr;
    const linePixels = pixels < 1 ? pixels : Math.round(pixels);
    const center = linePixels % 2 ? 0.5 : 0;
    const align = (position: number) => pixels < 1 ? position : (Math.round(position * dpr - center) + center) / dpr;
    const lineWidth = linePixels / dpr;
    const dash = lineWidth * 3, gap = lineWidth + 2;
    const dashPeriod = dash + gap;
    const xOrigin = major ? 0 : pan.x % dashPeriod - dashPeriod;
    const yOrigin = major ? 0 : pan.y % dashPeriod - dashPeriod;
    const spacing = major ? majorCell : cell;
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = major ? (theme === 'dark' ? '#44444f' : '#d9d7e2') : (theme === 'dark' ? '#34343d' : '#e5e4eb');
    ctx.setLineDash(major ? [] : [dash, gap]);
    ctx.beginPath();
    for (let i = 0, x = startX; x <= width + 1; x = startX + ++i * spacing) {
      if (major || i % GRID_MAJOR_INTERVAL !== 0) { const lineX = align(x); ctx.moveTo(lineX, yOrigin); ctx.lineTo(lineX, height); }
    }
    for (let i = 0, y = startY; y <= height + 1; y = startY + ++i * spacing) {
      if (major || i % GRID_MAJOR_INTERVAL !== 0) { const lineY = align(y); ctx.moveTo(xOrigin, lineY); ctx.lineTo(width, lineY); }
    }
    ctx.stroke();
  }
  ctx.restore();
}
export function drawCanvas(canvas: HTMLCanvasElement, state: State) {
  const ctx = canvas.getContext('2d')!, width = canvas.clientWidth, height = canvas.clientHeight;
  const dpr = devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, width, height); ctx.save();
  if (state.grid) drawGrid(ctx, state, width, height, dpr);
  ctx.translate(state.pan.x, state.pan.y); ctx.scale(state.zoom, state.zoom);
  const visible = visibleElements(state.elements, state.layers);
  // Editing draws the label's shape as previewed; a table is already resized in place.
  for (const element of visible) if (element.id !== state.editing?.id) drawElement(state.editing?.container?.id === element.id && element.type !== 'table' ? state.editing.container : element, ctx, state, true, false);
  const selectedRoots = visible.filter(element => state.selected.has(element.id) && !(element.containerId && state.selected.has(element.containerId)));
  const primary = selectedRoots.length === 1 ? selectedRoots[0] : undefined;
  const selectedOwner = primary && formulaOwner(primary, state.elements);
  const selectedFormula = selectedOwner && (isNumberBlock(selectedOwner) ? selectedOwner
    : state.elements.find(element => element.containerId === selectedOwner.id && isNumberBlock(element)));
  const onPage = (ref: { pageId?: string }) => ref.pageId === undefined || ref.pageId === state.activePageId;
  const sourceIds = state.editing?.formula ? new Set(state.numberHint ? [state.numberHint] : [])
    : new Set(selectedFormula?.numberBlock?.references.filter(onPage).map(ref => ref.targetId) ?? []);
  const cells = activeCells(state);
  const cellData = !state.editing?.formula && cells && state.elements.find(element => element.containerId === cells.table.id
    && element.id.endsWith(':' + state.tableSelection!.focus))?.cell;
  const cellReferences = state.editing?.formula ? state.editing.formulaData.references : cellData ? cellData.references : selectedFormula?.numberBlock?.references ?? [];
  ctx.save(); ctx.strokeStyle = state.theme === 'dark' ? '#b4afff' : '#6965db'; ctx.lineWidth = 1.5 / state.zoom;
  for (const ref of cellReferences.filter(onPage)) {
    const target = ref.targetId ? referenceBox(visible, ref.targetId, ref.endId) : undefined;
    if (target) drawSelectionBox(ctx, target.box, target.angle, 0, [4 / state.zoom, 3 / state.zoom]);
  }
  if (cells) {
    const box = cellRect(cells.table, cells.range);
    ctx.fillStyle = state.theme === 'dark' ? '#b4afff26' : '#6965db1a';
    ctx.save(); ctx.translate(box.x + box.width / 2, box.y + box.height / 2); ctx.rotate(cells.table.angle); ctx.fillRect(-box.width / 2, -box.height / 2, box.width, box.height); ctx.restore();
    ctx.lineWidth = 2 / state.zoom; drawSelectionBox(ctx, box, cells.table.angle, 0);
  }
  ctx.restore();
  if (sourceIds.size) {
    ctx.save(); ctx.strokeStyle = state.theme === 'dark' ? '#b4afff' : '#6965db';
    ctx.lineWidth = 1.5 / state.zoom;
    const dash = [4 / state.zoom, 3 / state.zoom];
    for (const source of visible) if (sourceIds.has(source.id) && source.id !== primary?.id) {
      drawSelectionBox(ctx, unrotatedBounds(source), source.angle, 5 / state.zoom, dash);
    }
    ctx.restore();
  }
  if (state.flowchart?.pageId === state.activePageId) for (const element of state.flowchart.elements) drawElement(element, ctx, state, true, false);
  const gesture = state.gesture;
  if (gesture?.kind === 'draw-table' && gesture.dragged) drawElement(gesture.table, ctx, state, true, false);
  const connecting = gesture?.kind === 'draw' ? state.elements.find(element => element.id === gesture.id) : gesture?.kind === 'endpoint' ? state.elements.find(element => element.id === gesture.originals[0].id) : null;
  if (connecting && isConnector(connecting)) {
    const points = connectorPoints(connecting);
    ctx.strokeStyle = state.theme === 'dark' ? '#b4afff' : '#6965db'; ctx.lineWidth = 1.5 / state.zoom;
    ctx.fillStyle = state.theme === 'dark' ? '#232329' : '#ffffff';
    for (const key of bindingKeys) if (connecting[key]) {
      const point = points[key === 'startBinding' ? 0 : points.length - 1];
      ctx.beginPath(); ctx.arc(point.x, point.y, 4.25 / state.zoom, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }
  if (selectedElements(state).length && !state.editing) {
    const selected = selectedElements(state), image = selected.length === 1 && selected[0].type === 'image' ? selected[0] : null;
    ctx.strokeStyle = state.theme === 'dark' ? '#b4afff' : '#6965db'; ctx.lineWidth = 1 / state.zoom;
    if (selected.length !== 1 || selected[0].type !== 'arrow') {
      const { box, angle } = selectionGeometry(state), pad = selectionPadding(state, selected);
      const boxes = individualSelectionBoxes(state, selected);
      if (boxes.length > 1) for (const { box, angle, pad } of boxes) drawSelectionBox(ctx, box, angle, pad);
      drawSelectionBox(ctx, box, angle, pad);
    }
    for (const h of selected.some(element => layerModel(state.elements, state.layers).locked.has(element.id)) ? [] : selectionHandles(state)) {
      if (h.key === 'midpoint') {
        ctx.fillStyle = state.theme === 'dark' ? '#b4afff80' : '#6965db80';
        ctx.beginPath(); ctx.arc(h.x, h.y, 5 / state.zoom, 0, Math.PI * 2); ctx.fill();
        continue;
      }
      ctx.fillStyle = state.theme === 'dark' ? '#232329' : '#ffffff';
      ctx.beginPath();
      if (h.key === 'rotate' || h.key === 'bend' || h.key.endsWith('Binding')) ctx.arc(h.x, h.y, 5 / state.zoom, 0, Math.PI * 2);
      else ctx.roundRect(h.x - 4 / state.zoom, h.y - 4 / state.zoom, 8 / state.zoom, 8 / state.zoom, image ? 2 / state.zoom : 0);
      ctx.fill(); ctx.stroke();
    }
  }
  if (state.gesture?.kind === 'marquee') {
    const { start, current } = state.gesture;
    ctx.fillStyle = '#6965db15'; ctx.strokeStyle = '#6965db'; ctx.lineWidth = 1 / state.zoom;
    ctx.fillRect(start.x, start.y, current.x - start.x, current.y - start.y); ctx.strokeRect(start.x, start.y, current.x - start.x, current.y - start.y);
  }
  ctx.restore();
}
export function mountCanvas(canvas: HTMLCanvasElement, store: Store) {
  let frame: number | null = null;
  const redraw = () => {
    if (frame !== null) return;
    frame = requestAnimationFrame(() => { frame = null; drawCanvas(canvas, store.getSnapshot()); });
  };
  const resize = () => { canvas.width = Math.round(canvas.clientWidth * (devicePixelRatio || 1)); canvas.height = Math.round(canvas.clientHeight * (devicePixelRatio || 1)); drawCanvas(canvas, store.getSnapshot()); };
  const unsubscribe = store.subscribe(redraw), unsubscribeImages = subscribeImages(redraw); window.addEventListener('resize', resize); resize();
  return () => { unsubscribe(); unsubscribeImages(); window.removeEventListener('resize', resize); if (frame !== null) cancelAnimationFrame(frame); };
}
