import { bounds, hitTest, resizeElement, resizeLocalElement, sceneBounds, unrotatedBounds, rotatePoint, normalizeAngle, pointInElementBounds } from '../scene';
import { linkAt } from '../text';
import type { Controller } from './controller';
import type { Element, Point } from '../types';
import { pickHandle, selectionGeometry } from './canvas';
import { activeCells } from './table-session';
import { snapshot, type Gesture } from './store';
import { expandGroups } from './groups';
import { boundLabel, rowMinimum, textContainer } from '../bound-text';
import { arrowType, bindEndpoint, connectorPoints, isConnector, moveConnectorEndpoint, moveElbowSegment, setConnectorPoints, setConnectorRoute, snapEndpoint } from '../connectors';
import { isNumberBlock } from '../formulas';
import { NOTE_MIN_SIZE } from '../notes';
import { axisTracks, cellAt, insideTable, isCellText, isTable, mergeRanges, MIN_COLUMN_WIDTH, MIN_ROW_HEIGHT, offsets, tablePoint, total, indexOfKey, type Axis, type Table } from '../table';
import type { TableHover } from './store';
const resizeDirections = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'];
const maxShapeInteriorTextEditSize = 500;

export function mountGestures(a: Controller) {
  const pick = (p: Point, elements = a.interactive()) => [...elements].reverse().find(element =>
    hitTest(element, p, 7 / a.state.zoom) || isNumberBlock(element) && pointInElementBounds(element, p));
  const textTarget = (p: Point) => [...a.visible()].reverse().find(element => hitTest(textContainer(element) ? { ...element, backgroundColor: '#ffffff' } : element, p, 7 / a.state.zoom));
  const followers = () => snapshot(a.state.elements.filter(element => isConnector(element) && (element.startBinding || element.endBinding)));
  const resizeOriginals = () => {
    const elements = a.objects.editable();
    return snapshot(elements.filter(element => !boundLabel(element) || !elements.some(parent => parent.id === element.containerId)));
  };
  /** The inner or far edge grid line under a point, as the index of the track before it. */
  function trackLine(table: Table, p: Point) {
    const local = tablePoint(table, p), tolerance = 5 / a.state.zoom, merges = mergeRanges(table.table);
    const rows = offsets(table.table.rows), columns = offsets(table.table.columns);
    const row = rows.findIndex((_, line) => line > 0 && line < rows.length - 1 && Math.abs(local.y - rows[line]) <= tolerance);
    const column = columns.findIndex((_, line) => line > 0 && line < columns.length - 1 && Math.abs(local.x - columns[line]) <= tolerance);
    const at = (list: number[], value: number) => list.findIndex((edge, line) => line > 0 && value < edge) - 1;
    if (column > 0 && !merges.some(range => column > range.left && column <= range.right && at(rows, local.y) >= range.top && at(rows, local.y) <= range.bottom)) return { axis: 'column' as Axis, index: column - 1 };
    if (row > 0 && !merges.some(range => row > range.top && row <= range.bottom && at(columns, local.x) >= range.left && at(columns, local.x) <= range.right)) return { axis: 'row' as Axis, index: row - 1 };
  }
  // An unselected table offers its lines unless it belongs to a group or a wider selection.
  const canResizeLines = (table: Table) => !a.state.selected.has(table.id) && !table.groupIds.length;
  /** What the table controls should offer for a pointer position, including the margin outside the table. */
  function tableHover(p: Point): TableHover | null {
    const s = a.state, reach = 32 / s.zoom, near = 8 / s.zoom;
    for (const table of [...a.interactive()].reverse()) {
      if (!isTable(table)) continue;
      const local = tablePoint(table, p);
      if (local.x < -reach || local.y < -reach || local.x > table.width + near || local.y > table.height + near) continue;
      const rows = offsets(table.table.rows), columns = offsets(table.table.columns);
      const line = (list: number[], value: number) => { const index = list.findIndex(edge => Math.abs(value - edge) <= near); return index < 0 ? null : index; };
      const at = (list: number[], value: number) => Math.max(0, list.slice(0, -1).filter(edge => value >= edge).length - 1);
      return { tableId: table.id, rowLine: line(rows, local.y), columnLine: line(columns, local.x), row: at(rows, local.y), column: at(columns, local.x) };
    }
    return null;
  }
  let lastPointer: PointerEvent | null = null;
  let namePress: { id: string; start: Point; down: PointerEvent } | undefined;
  function startMove(element: Element, start: Point, event: PointerEvent) {
    const s = a.state;
    const beforeCopy = event.altKey ? { selection: new Set(s.selected), editingGroup: s.editingGroup } : undefined;
    if (event.shiftKey || !s.selected.has(element.id)) a.objects.select(element.id, event.shiftKey);
    let duplicate: Extract<Gesture, { kind: 'move' }>['duplicate'];
    if (beforeCopy) {
      const copies = a.objects.copies({ x: 0, y: 0 });
      if (copies.length) {
        duplicate = { ...beforeCopy, ids: copies.map(copy => copy.id) };
        s.elements.push(...copies);
        s.selected = new Set(duplicate.ids);
      }
    }
    const originals = snapshot(a.objects.editable());
    const { x, y } = sceneBounds(originals);
    s.gesture = { kind: 'move', start, anchor: { x, y }, originals, followers: followers(), duplicate };
    if (innerWidth > 760) s.panel = true;
  }
  function showSnapHint(snapped: ReturnType<typeof snapEndpoint>) {
    a.state.connectorHint = snapped?.hint ? snapped.point : null;
  }
  function snapWithHint(point: Point) {
    const s = a.state, snapped = s.preferences.arrowBinding ? snapEndpoint(a.interactive(), point, s.zoom) : null;
    showSnapHint(snapped);
    return snapped;
  }
  a.listen(a.root, 'pointerdown', event => {
    const label = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-drag-shape]');
    if (!label || event.button !== 0 || !event.isPrimary || a.state.gesture) return;
    namePress = { id: label.dataset.dragShape!, start: a.point(event), down: event };
    label.setPointerCapture(event.pointerId);
  });
  a.listen(document, 'lostpointercapture', event => {
    if (namePress && namePress.down.pointerId === event.pointerId) namePress = undefined;
  });
  a.listen(window, 'blur', () => { namePress = undefined; });
  a.listen(a.canvas, 'pointerdown', event => {
    if (namePress || event.button !== 0 && event.button !== 1) return;
    lastPointer = event;
    const s = a.state, p = a.point(event);
    if (event.button === 0 && !s.space && s.editing?.formula) {
      const hit = textTarget(p);
      const table = a.tables.owner(hit);
      if (table) {
        event.preventDefault();
        const from = cellAt(table, p), start = a.numbers.pickCells(table, from);
        if (start !== undefined) { a.canvas.setPointerCapture(event.pointerId); s.gesture = { kind: 'formula-cells', tableId: table.id, from, start }; }
        return;
      }
      const source = hit && a.numbers.sourceAt(hit);
      if (source) { event.preventDefault(); a.numbers.pick(source); return; }
    }
    a.text.finish(); s.menu = false; s.connectorHint = null;
    const clicked = pick(p);
    if ((event.ctrlKey || event.metaKey) && clicked?.link) {
      event.preventDefault(); window.open(clicked.link, '_blank', 'noopener,noreferrer'); return;
    }
    if ((event.ctrlKey || event.metaKey) && clicked?.type === 'text') {
      const link = linkAt(clicked, p, a.ctx); if (link) { event.preventDefault(); window.open(link, '_blank', 'noopener,noreferrer'); return; }
    }
    if (s.tool === 'text' && !s.space && event.button === 0) {
      event.preventDefault();
      const note = clicked?.type === 'stickynote' ? clicked : clicked?.containerId ? s.elements.find(element => element.id === clicked.containerId && element.type === 'stickynote') : undefined;
      a.text.edit(a.snap(p, event.ctrlKey || event.metaKey), note ?? a.tables.owner(clicked));
      return;
    }
    a.canvas.focus({ preventScroll: true }); a.canvas.setPointerCapture(event.pointerId);
    if (s.tool === 'hand' || s.space || event.button === 1) { s.gesture = { kind: 'pan', start: { x: event.clientX, y: event.clientY }, pan: { ...s.pan } }; return; }
    if (s.tool === 'eraser') {
      s.gesture = { kind: 'erase', snapshot: snapshot(s.elements) }; if (clicked) a.removeElements(new Set([a.tables.owner(clicked)?.id ?? clicked.id]), false); s.selected.clear(); return;
    }
    if (s.tool === 'selection') {
      if (a.selected().some(element => a.isLocked(element))) s.selected.clear();
      const handle = pickHandle(s, p);
      if (handle?.key === 'startBinding' || handle?.key === 'endBinding') {
        s.gesture = { kind: 'endpoint', end: handle.key, originals: snapshot(a.objects.editable()) }; return;
      }
      if (handle?.pointIndex !== undefined) {
        s.gesture = { kind: 'bend', start: p, anchor: { x: handle.x, y: handle.y }, index: handle.pointIndex, original: snapshot(a.selected()[0]) };
        return;
      }
      if (handle?.key === 'rotate') {
        const { box, angle } = selectionGeometry(s), center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        s.gesture = { kind: 'rotate', center, box, initialAngle: angle, delta: 0, startAngle: Math.atan2(p.y - center.y, p.x - center.x), originals: snapshot(a.objects.editable()), followers: followers() }; return;
      }
      if (handle) {
        const { box, angle } = selectionGeometry(s);
        const sideAnchor = handle.key.length === 1 ? { x: handle.x, y: handle.y } : undefined;
        s.gesture = { kind: 'resize', start: p, sideAnchor, handle: handle.key, box, angle, originals: resizeOriginals(), followers: followers() };
        return;
      }
      let element = clicked && boundLabel(clicked) ? s.elements.find(parent => parent.id === clicked.containerId) ?? clicked : clicked;
      if (element && a.isLocked(element)) return;
      if (!element && s.selected.size) {
        const selected = a.selected(), box = sceneBounds(selected);
        if (selected.length === 1 ? selected[0].type !== 'arrow' && pointInElementBounds(selected[0], p) : p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height) element = selected[0];
      }
      // Inside a table that is already selected, the pointer works on cells and grid lines.
      const resizable = element && isTable(element) && !event.altKey && insideTable(element, p) ? element : undefined;
      const sole = !!resizable && s.selected.size === 1 && s.selected.has(resizable.id);
      // Grid lines can be dragged straight away, without selecting the table first.
      const line = resizable && (sole || canResizeLines(resizable) && !event.shiftKey) ? trackLine(resizable, p) : undefined;
      if (resizable && line) {
        if (!sole) { s.selected = new Set([resizable.id]); s.tableSelection = null; }
        s.gesture = { kind: 'track', ...line, start: p, original: snapshot(resizable) }; return;
      }
      const table = sole ? resizable : undefined;
      if (table) {
        const cell = cellAt(table, p), selection = s.tableSelection;
        const previous = event.shiftKey && selection?.tableId === table.id ? indexOfKey(table.table, selection.anchor) : undefined;
        a.tables.select(table, previous ?? cell, cell);
        s.gesture = { kind: 'cells', tableId: table.id, anchor: previous ?? cell };
        if (innerWidth > 760) s.panel = true;
        return;
      }
      s.tableSelection = null;
      if (element) {
        startMove(element, p, event);
        // A click on a table highlights its cell at once; dragging still moves the table.
        if (isTable(element) && s.gesture?.kind === 'move' && !event.shiftKey && !event.altKey && insideTable(element, p)) s.gesture.cell = cellAt(element, p);
      } else {
        if (s.editingGroup) {
          const box = sceneBounds(s.elements.filter(element => element.groupIds.includes(s.editingGroup!)));
          if (p.x < box.x || p.x > box.x + box.width || p.y < box.y || p.y > box.y + box.height) s.editingGroup = null;
        }
        const initial = event.shiftKey ? new Set(s.selected) : new Set<string>(); s.selected = initial; s.gesture = { kind: 'marquee', start: p, current: p, initial };
      }
    } else {
      if (s.tool === 'stickynote' && event.pointerType === 'touch') event.preventDefault();
      const start = a.snap(p, s.tool === 'freedraw' || event.ctrlKey || event.metaKey), element = a.createDrawingElement(s.tool, start);
      if (isTable(element)) {
        s.gesture = { kind: 'draw-table', start, pressedAt: { x: event.clientX, y: event.clientY }, table: element, dragged: false };
        s.selected.clear(); s.tableSelection = null; s.tableHover = null;
        return;
      }
      if (['line', 'arrow', 'freedraw'].includes(s.tool)) element.points = [[0, 0], [0, 0]];
      if (isConnector(element) && s.preferences.arrowBinding) {
        const snapped = snapWithHint(p);
        if (snapped) { element.x = snapped.point.x; element.y = snapped.point.y; element.startBinding = snapped.binding; Object.assign(start, snapped.point); }
      }
      s.elements.push(element); s.gesture = { kind: 'draw', start, id: element.id }; s.selected.clear();
    }
  });
  function updatePointer(event: PointerEvent, shiftKey = event.shiftKey, bypassGrid = event.ctrlKey || event.metaKey) {
    const s = a.state, gesture = s.gesture, p = a.point(event);
    if (!gesture) {
      const hover = s.tool === 'selection' && !s.space && !s.editing && !s.tableMenu ? tableHover(p) : null;
      if (!s.tableMenu && JSON.stringify(hover) !== JSON.stringify(s.tableHover)) s.tableHover = hover;
      if (['arrow', 'line'].includes(s.tool) && !s.space) snapWithHint(p);
      else s.connectorHint = null;
      if (s.tool === 'selection') {
        const element = pick(p), handle = pickHandle(s, p);
        if ((event.metaKey || event.ctrlKey) && element && (element.link || element.type === 'text' && linkAt(element, p, a.ctx))) s.cursor = 'pointer';
        else if (handle?.key === 'rotate') s.cursor = 'grab';
        else if (handle && (handle.key.endsWith('Binding') || handle.pointIndex !== undefined)) s.cursor = 'crosshair';
        else if (handle) {
          const step = Math.round(selectionGeometry(s).angle / (Math.PI / 4));
          const direction = resizeDirections.at((resizeDirections.indexOf(handle.key) + step) % resizeDirections.length);
          s.cursor = `${direction}-resize`;
        } else s.cursor = element ? 'move' : 'default';
        const table = !handle && element ? a.tables.owner(element) : undefined;
        if (table && insideTable(table, p)) {
          const sole = s.selected.size === 1 && s.selected.has(table.id);
          const line = sole || canResizeLines(table) ? trackLine(table, p) : undefined;
          if (line) s.cursor = line.axis === 'row' ? 'row-resize' : 'col-resize';
          else if (sole) s.cursor = 'cell';
        }
      }
      return;
    }
    if (gesture.kind === 'cells') {
      const table = a.tables.table(gesture.tableId);
      if (table) a.tables.select(table, gesture.anchor, cellAt(table, p));
    } else if (gesture.kind === 'formula-cells') {
      const table = a.tables.table(gesture.tableId);
      if (table) a.numbers.pickCells(table, gesture.from, cellAt(table, p), gesture.start);
    } else if (gesture.kind === 'track') {
      const { original, axis, index, start } = gesture, element = a.tables.table(original.id)!;
      Object.assign(element, snapshot(original));
      const move = rotatePoint({ x: p.x - start.x, y: p.y - start.y }, { x: 0, y: 0 }, -original.angle);
      // The line trades space between its two neighbors, so the table's edges stay where they are.
      const list = axisTracks(element.table, axis), before = list[index], after = list[index + 1];
      const texts = [...a.tables.texts(element).values()];
      const minimum = (track: number) => axis === 'row' ? rowMinimum(element, texts, track, a.ctx) : MIN_COLUMN_WIDTH;
      const delta = Math.max(Math.min(0, minimum(index) - before.size), Math.min(Math.max(0, after.size - minimum(index + 1)), axis === 'row' ? move.y : move.x));
      before.size += delta; after.size -= delta;
    } else if (gesture.kind === 'pan') s.pan = { x: gesture.pan.x + event.clientX - gesture.start.x, y: gesture.pan.y + event.clientY - gesture.start.y };
    else if (gesture.kind === 'draw-table') {
      const { pressedAt, start, table } = gesture;
      // Measure drag intent in screen pixels before applying grid snapping.
      if (!gesture.dragged && Math.hypot(event.clientX - pressedAt.x, event.clientY - pressedAt.y) < 5) return;
      gesture.dragged = true;
      const end = a.snap(p, bypassGrid), dx = end.x - start.x, dy = end.y - start.y;
      const { columns, rows } = table.table;
      const columnWidth = Math.max(MIN_COLUMN_WIDTH, Math.abs(dx) / columns.length);
      const rowHeight = Math.max(MIN_ROW_HEIGHT, Math.abs(dy) / rows.length);
      for (const column of columns) column.size = columnWidth;
      for (const row of rows) row.size = rowHeight;
      const width = total(columns), height = total(rows);
      Object.assign(table, { width, height, x: dx < 0 ? start.x - width : start.x, y: dy < 0 ? start.y - height : start.y });
    } else if (gesture.kind === 'draw') {
      const element = s.elements.find(e => e.id === gesture.id)!, end = a.snap(p, bypassGrid || element.type === 'freedraw');
      let dx = end.x - gesture.start.x, dy = end.y - gesture.start.y;
      if (element.type === 'stickynote' ? !shiftKey : shiftKey) {
        if (['line', 'arrow'].includes(element.type)) { const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4, length = Math.hypot(dx, dy); dx = Math.cos(angle) * length; dy = Math.sin(angle) * length; }
        else { const size = Math.max(Math.abs(dx), Math.abs(dy)); dx = (Math.sign(dx) || 1) * size; dy = (Math.sign(dy) || 1) * size; }
      }
      element.width = dx; element.height = dy;
      if (element.type === 'freedraw') { const last = element.points.at(-1)!; if (Math.hypot(dx - last[0], dy - last[1]) > 1 / s.zoom) element.points.push([dx, dy]); }
      else if (isConnector(element)) {
        setConnectorRoute(element, [gesture.start, { x: gesture.start.x + dx, y: gesture.start.y + dy }]);
        if (s.preferences.arrowBinding) {
          const endpoint = snapWithHint(shiftKey ? { x: gesture.start.x + dx, y: gesture.start.y + dy } : p)?.point;
          showSnapHint(bindEndpoint(element, 'endBinding', endpoint ?? { x: gesture.start.x + dx, y: gesture.start.y + dy }, a.interactive(), s.zoom));
        }
      }
    } else if (gesture.kind === 'endpoint') {
      const original = gesture.originals[0], element = s.elements.find(element => element.id === original.id)!;
      Object.assign(element, snapshot(original));
      let end = a.snap(p, bypassGrid);
      if (shiftKey) {
        const points = connectorPoints(original), fixed = points[gesture.end === 'startBinding' ? points.length - 1 : 0];
        const angle = Math.round(Math.atan2(end.y - fixed.y, end.x - fixed.x) / (Math.PI / 4)) * Math.PI / 4, length = Math.hypot(end.x - fixed.x, end.y - fixed.y);
        end = { x: fixed.x + Math.cos(angle) * length, y: fixed.y + Math.sin(angle) * length };
      }
      end = snapWithHint(shiftKey ? end : p)?.point ?? end;
      if (s.preferences.arrowBinding) showSnapHint(bindEndpoint(element, gesture.end, end, a.interactive(), s.zoom));
      else {
        element[gesture.end] = null;
        moveConnectorEndpoint(element, gesture.end, end);
      }
    } else if (gesture.kind === 'bend') {
      const { original } = gesture, element = s.elements.find(element => element.id === original.id)!;
      const dx = p.x - gesture.start.x, dy = p.y - gesture.start.y;
      if (element.points.length === 2 && Math.hypot(dx, dy) < 4 / s.zoom) return;
      const bend = a.snap({ x: gesture.anchor.x + dx, y: gesture.anchor.y + dy }, bypassGrid);
      if (arrowType(original) === 'right-angle') {
        const points = moveElbowSegment(original, gesture.index, gesture.anchor, bend);
        if (points) {
          element.manualBend = true;
          setConnectorPoints(element, points);
        } else {
          Object.assign(element, snapshot(original));
          if (!original.manualBend) delete element.manualBend;
        }
        return;
      }
      const points = connectorPoints(original);
      if (points.length === 2) points.splice(gesture.index, 0, bend);
      else points[gesture.index] = bend;
      element.manualBend = true;
      setConnectorPoints(element, points);
    } else if (gesture.kind === 'move') {
      let dx = p.x - gesture.start.x, dy = p.y - gesture.start.y;
      if (gesture.cell) {
        // A shaky click must not nudge the table.
        if (Math.hypot(dx, dy) * s.zoom < 4) return;
        delete gesture.cell;
      }
      const horizontal = Math.abs(dx) > Math.abs(dy);
      if (s.grid && !bypassGrid) {
        if (Math.hypot(dx, dy) * s.zoom < 3) dx = dy = 0;
        else {
          const { x, y } = gesture.anchor, target = a.snap({ x: x + dx, y: y + dy });
          dx = target.x - x; dy = target.y - y;
        }
      }
      if (shiftKey) { if (horizontal) dy = 0; else dx = 0; }
      for (const original of gesture.originals) {
        const element = s.elements.find(e => e.id === original.id)!;
        Object.assign(element, snapshot(original), { x: original.x + dx, y: original.y + dy });
      }
    } else if (gesture.kind === 'rotate') {
      const { center, originals, startAngle } = gesture;
      if (Math.hypot(p.x - center.x, p.y - center.y) < 1 / s.zoom) return;
      let angle = gesture.initialAngle + Math.atan2(p.y - center.y, p.x - center.x) - startAngle;
      if (shiftKey) angle = Math.round(angle / (Math.PI / 12)) * Math.PI / 12;
      gesture.delta = angle - gesture.initialAngle;
      for (const original of originals) {
        const box = unrotatedBounds(original), oldCenter = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const nextCenter = rotatePoint(oldCenter, center, gesture.delta);
        Object.assign(s.elements.find(element => element.id === original.id)!, snapshot(original), { x: original.x + nextCenter.x - oldCenter.x, y: original.y + nextCenter.y - oldCenter.y, angle: normalizeAngle(original.angle + gesture.delta) });
      }
    } else if (gesture.kind === 'resize') {
      const { box, sideAnchor, start, handle } = gesture;
      const pointer = a.snap(sideAnchor ? { x: sideAnchor.x + p.x - start.x, y: sideAnchor.y + p.y - start.y } : p, bypassGrid);
      const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      const end = rotatePoint(pointer, center, -gesture.angle); let x1 = box.x, y1 = box.y, x2 = box.x + box.width, y2 = box.y + box.height;
      if (gesture.originals.length === 1 && gesture.originals[0].type === 'stickynote') {
        const original = gesture.originals[0], handle = gesture.handle, corner = handle.length === 2;
        if (handle.includes('w')) x1 = Math.min(end.x, x2 - NOTE_MIN_SIZE);
        if (handle.includes('e')) x2 = Math.max(end.x, x1 + NOTE_MIN_SIZE);
        if (handle.includes('n')) y1 = Math.min(end.y, y2 - NOTE_MIN_SIZE);
        if (handle.includes('s')) y2 = Math.max(end.y, y1 + NOTE_MIN_SIZE);
        let width = x2 - x1, height = y2 - y1;
        if (corner ? !shiftKey : shiftKey) {
          const scale = corner ? Math.max(width / box.width, height / box.height) : handle === 'w' || handle === 'e' ? width / box.width : height / box.height;
          width = Math.max(NOTE_MIN_SIZE, box.width * scale); height = Math.max(NOTE_MIN_SIZE, box.height * scale);
          x1 = handle.includes('w') ? x2 - width : handle.includes('e') ? x1 : center.x - width / 2;
          y1 = handle.includes('n') ? y2 - height : handle.includes('s') ? y1 : center.y - height / 2;
        }
        const nextCenter = rotatePoint({ x: x1 + width / 2, y: y1 + height / 2 }, center, original.angle);
        Object.assign(s.elements.find(element => element.id === original.id)!, snapshot(original), {
          x: nextCenter.x - width / 2, y: nextCenter.y - height / 2, width, height,
          baseHeight: handle === 'w' || handle === 'e' ? original.baseHeight ?? original.height : height,
          fontSize: corner && !shiftKey ? Math.max(16, original.fontSize * width / box.width) : original.fontSize,
        }); return;
      }
      if (gesture.originals.length === 1 && (gesture.originals[0].type === 'image' || gesture.originals[0].angle) && (!sideAnchor || gesture.originals[0].type === 'text')) {
        const original = gesture.originals[0], b = unrotatedBounds(original), center = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
        const sx = gesture.handle.includes('w') ? -1 : 1, sy = gesture.handle.includes('n') ? -1 : 1;
        if (original.type === 'text' && ['w', 'e'].includes(gesture.handle)) {
          const fixed = rotatePoint({ x: sx < 0 ? b.x + b.width : b.x, y: b.y }, center, original.angle);
          const local = rotatePoint({ x: pointer.x - fixed.x, y: pointer.y - fixed.y }, { x: 0, y: 0 }, -original.angle);
          const resized = { ...snapshot(original), x: 0, y: 0, textWidth: Math.max(8, Math.min(10000, sx * local.x)) };
          a.measure(resized);
          const offset = rotatePoint({ x: sx * resized.width / 2, y: resized.height / 2 }, { x: 0, y: 0 }, original.angle);
          Object.assign(s.elements.find(element => element.id === original.id)!, resized, { x: fixed.x + offset.x - resized.width / 2, y: fixed.y + offset.y - resized.height / 2 }); return;
        }
        const fixed = rotatePoint({ x: sx < 0 ? b.x + b.width : b.x, y: sy < 0 ? b.y + b.height : b.y }, center, original.angle);
        const local = rotatePoint({ x: pointer.x - fixed.x, y: pointer.y - fixed.y }, { x: 0, y: 0 }, -original.angle);
        let width = b.width ? Math.max(2, sx * local.x) : 0, height = b.height ? Math.max(2, sy * local.y) : 0;
        if (original.type === 'text') {
          const scale = Math.max(8 / original.fontSize, (sx * local.x * b.width + sy * local.y * b.height) / (b.width ** 2 + b.height ** 2 || 1));
          width = b.width * scale; height = b.height * scale;
        } else if ((original.type === 'image' || shiftKey) && b.width) { width = Math.max(width, b.height ? 2 * b.width / b.height : 2); height = width * b.height / b.width; }
        const resized = resizeLocalElement(snapshot(original), { x: 0, y: 0, width, height });
        if (resized.type === 'text') a.measure(resized);
        const actual = unrotatedBounds(resized), nextCenter = rotatePoint({ x: sx * actual.width / 2, y: sy * actual.height / 2 }, { x: 0, y: 0 }, original.angle);
        resized.x += fixed.x + nextCenter.x - actual.width / 2 - actual.x;
        resized.y += fixed.y + nextCenter.y - actual.height / 2 - actual.y;
        Object.assign(s.elements.find(element => element.id === original.id)!, resized); return;
      }
      if (gesture.originals.length === 1 && gesture.originals[0].type === 'text' && ['w', 'e'].includes(gesture.handle)) {
        const element = s.elements.find(e => e.id === gesture.originals[0].id)!;
        const width = Math.max(8, Math.min(10000, gesture.handle === 'w' ? x2 - end.x : end.x - x1));
        Object.assign(element, snapshot(gesture.originals[0]), { textWidth: width, x: gesture.handle === 'w' ? x2 - width : x1 });
        a.measure(element); return;
      }
      if (handle.includes('w')) x1 = Math.min(end.x, x2 - 2);
      if (handle.includes('e')) x2 = Math.max(end.x, x1 + 2);
      if (handle.includes('n')) y1 = Math.min(end.y, y2 - 2);
      if (handle.includes('s')) y2 = Math.max(end.y, y1 + 2);
      let w = x2 - x1, h = y2 - y1;
      const text = gesture.originals.filter(element => element.type === 'text');
      if (sideAnchor && (shiftKey || text.length || gesture.originals.some(element => element.type === 'image') && box.width && box.height)) {
        const horizontal = handle === 'w' || handle === 'e';
        const scale = Math.max(horizontal ? w / (box.width || 1) : h / (box.height || 1), ...text.map(element => 8 / element.fontSize));
        w = box.width * scale; h = box.height * scale;
        if (horizontal) { x1 = handle === 'w' ? x2 - w : x1; y1 = center.y - h / 2; }
        else { x1 = center.x - w / 2; y1 = handle === 'n' ? y2 - h : y1; }
      } else if (text.length) {
        const scale = Math.max(...text.map(element => 8 / element.fontSize), (w * box.width + h * box.height) / (box.width ** 2 + box.height ** 2 || 1));
        w = box.width * scale; h = box.height * scale;
        if (gesture.handle.includes('w')) x1 = x2 - w;
        if (gesture.handle.includes('n')) y1 = y2 - h;
      } else if (!sideAnchor && (shiftKey || gesture.originals.some(element => element.type === 'image' || element.angle))) { const ratio = box.width / (box.height || 1); h = w / ratio; if (gesture.handle.includes('n')) y1 = y2 - h; }
      for (const original of gesture.originals) {
        if (gesture.angle) {
          const local = unrotatedBounds(original), oldCenter = rotatePoint({ x: local.x + local.width / 2, y: local.y + local.height / 2 }, center, -gesture.angle);
          const nextCenter = rotatePoint({ x: x1 + (oldCenter.x - box.x) / (box.width || 1) * w, y: y1 + (oldCenter.y - box.y) / (box.height || 1) * h }, center, gesture.angle);
          const resized = resizeLocalElement(snapshot(original), { x: 0, y: 0, width: local.width * w / (box.width || 1), height: local.height * h / (box.height || 1) });
          if (resized.type === 'text') a.measure(resized);
          const actual = unrotatedBounds(resized); resized.x += nextCenter.x - actual.x - actual.width / 2; resized.y += nextCenter.y - actual.y - actual.height / 2;
          Object.assign(s.elements.find(element => element.id === original.id)!, resized); continue;
        }
        const b = bounds(original), resized = resizeElement(snapshot(original), { x: x1 + (b.x - box.x) / (box.width || 1) * w, y: y1 + (b.y - box.y) / (box.height || 1) * h, width: b.width / (box.width || 1) * w, height: b.height / (box.height || 1) * h });
        if (resized.type === 'text') {
          a.measure(resized);
          if (gesture.originals.length === 1) {
            if (gesture.handle.includes('w')) resized.x = box.x + box.width - resized.width;
            if (gesture.handle.includes('n')) resized.y = box.y + box.height - resized.height;
          }
        }
        Object.assign(s.elements.find(e => e.id === original.id)!, resized);
      }
    } else if (gesture.kind === 'marquee') {
      gesture.current = p; const left = Math.min(gesture.start.x, p.x), top = Math.min(gesture.start.y, p.y), right = Math.max(gesture.start.x, p.x), bottom = Math.max(gesture.start.y, p.y);
      s.selected = new Set(gesture.initial);
      for (const element of a.interactive()) { if (isCellText(element)) continue; const b = bounds(element); if ((!s.editingGroup || element.groupIds.includes(s.editingGroup)) && b.x >= left && b.y >= top && b.x + b.width <= right && b.y + b.height <= bottom) s.selected.add(element.id); }
      s.selected = expandGroups(s.elements, s.selected, s.editingGroup);
    } else if (gesture.kind === 'erase') { const element = pick(p); if (element) a.removeElements(new Set([a.tables.owner(element)?.id ?? element.id]), false); }
  }
  function updateGeometry() {
    const gesture = a.state.gesture;
    if (!gesture || gesture.kind === 'draw-table') return;
    if (gesture.kind === 'move' || gesture.kind === 'resize' || gesture.kind === 'rotate') a.rebindConnectors(gesture.originals);
    a.syncGeometry();
  }
  a.listen(a.root, 'pointermove', event => {
    if (namePress && namePress.down.pointerId === event.pointerId) {
      const { id, start, down } = namePress;
      if (Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) < 4) return;
      namePress = undefined;
      const s = a.state, element = a.interactive().find(element => element.id === id);
      if (!element || s.gesture || s.tool !== 'selection' || s.space || s.editing?.formula) return;
      a.canvas.setPointerCapture(event.pointerId);
      a.canvas.focus({ preventScroll: true });
      if (a.selected().some(element => a.isLocked(element))) s.selected.clear();
      startMove(element, start, down);
      s.cursor = 'move';
    } else if (event.target !== a.canvas) return;
    lastPointer = event;
    updatePointer(event);
    updateGeometry();
  });
  a.listen(a.canvas, 'pointerleave', () => { if (!a.state.gesture) { a.state.connectorHint = null; lastPointer = null; } });
  for (const type of ['keydown', 'keyup'] as const) a.listen(document, type, event => {
    if (event.repeat || !lastPointer) return;
    const shift = event.key === 'Shift';
    if (!shift && (!a.state.grid || !['Control', 'Meta'].includes(event.key) || lastPointer.type !== 'pointermove')) return;
    const gesture = a.state.gesture;
    if (gesture?.kind === 'endpoint' || gesture?.kind === 'bend' || gesture?.kind === 'move' || gesture?.kind === 'resize' || shift && gesture?.kind === 'rotate' || !shift && gesture?.kind === 'draw-table' || gesture?.kind === 'draw' && a.state.elements.find(e => e.id === gesture.id)?.type !== 'freedraw') {
      updatePointer(lastPointer, shift && type === 'keydown' || event.shiftKey, event.ctrlKey || event.metaKey);
      updateGeometry();
    }
  });
  for (const type of ['pointerup', 'pointercancel'] as const) a.listen(a.root, type, event => {
    if (namePress && namePress.down.pointerId === event.pointerId) namePress = undefined;
    if (event.target !== a.canvas) return;
    if (type === 'pointerup' && a.state.gesture?.kind === 'draw-table') updatePointer(event);
    a.finishGesture(type === 'pointercancel');
    lastPointer = null;
  });
  a.listen(a.canvas, 'contextmenu', event => {
    event.preventDefault(); if (a.state.editing?.formula) return;
    // Right clicking the selected cells opens their menu instead of the object menu.
    const cells = activeCells(a.state), p = a.point(event);
    if (cells && insideTable(cells.table, p)) {
      const { row, column } = cellAt(cells.table, p), { range } = cells;
      if (row >= range.top && row <= range.bottom && column >= range.left && column <= range.right) { a.state.tableMenu = { axis: 'column', x: event.clientX, y: event.clientY }; return; }
    }
    a.objects.openMenu(event.clientX, event.clientY, a.point(event));
  });
  a.listen(a.canvas, 'dblclick', event => {
    if (a.state.editing?.formula || !['selection', 'text'].includes(a.state.tool)) return;
    const p = a.point(event), target = a.state.tool === 'selection' ? textTarget(p) : undefined;
    const member = target && boundLabel(target) ? a.state.elements.find(element => element.id === target.containerId) ?? target : target;
    if (member && !a.isLocked(member) && a.objects.enterGroup(member.id)) { event.preventDefault(); return; }
    if (member && isTable(member) && a.state.tool === 'selection') { event.preventDefault(); if (!a.isLocked(member)) a.text.editCell(member, cellAt(member, p)); return; }
    if (target && target.type !== 'text' && !textContainer(target)) return;
    event.preventDefault();
    if (member && member.type !== 'stickynote' && textContainer(member)) {
      const { width, height } = unrotatedBounds(member);
      if (Math.max(width, height) > maxShapeInteriorTextEditSize && !hitTest({ ...member, backgroundColor: 'transparent' }, p, 7 / a.state.zoom)) return a.text.edit(p);
    }
    a.text.edit(p, target);
  });
  a.listen(a.canvas, 'wheel', event => {
    event.preventDefault(); a.cancelLayerNavigation(); a.text.finish(); a.state.contextMenu = null;
    if (event.ctrlKey || event.metaKey) a.zoom(a.state.zoom * Math.exp(-event.deltaY * .008), { x: event.offsetX, y: event.offsetY });
    else { a.state.pan.x -= event.shiftKey ? event.deltaY : event.deltaX; a.state.pan.y -= event.shiftKey ? event.deltaX : event.deltaY; a.persistence.schedule(); }
  }, { passive: false });
}
