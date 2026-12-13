import { GRID_SIZE } from './grid';
import { createElement, rotatePoint, unrotatedBounds } from './scene';
import { layout } from './text';
import type { Element, Style, TextContext } from './types';
import { CELL_PADDING, cellRange, indexOfKey, isCellText, isTable, MIN_COLUMN_WIDTH, MIN_ROW_HEIGHT, parseCellId, rangeBox, syncTableSize, tableWorldPoint, type Table } from './table';
import { fitStickyNote } from './notes';

export const textContainer = (element: Element) => ['rectangle', 'ellipse', 'diamond', 'stickynote'].includes(element.type);
export const boundLabel = (element: Element) => element.type === 'text' && !!element.containerId;

export function createBoundText(container: Element, value: string, style: Partial<Style>): Element {
  const text = createElement('text', container.x + 16, container.y + 16, { textAlign: 'center', ...style });
  container.boundElements = [{ id: text.id, type: 'text' }];
  return { ...text, text: value, width: container.width - 32, height: text.fontSize * 1.25, containerId: container.id, verticalAlign: 'middle' };
}

// 'grown' rounds only a side the label forces to grow; 'all' also rounds sides that already fit.
export type GridFit = 'grown' | 'all';

export function fitBoundText(text: Element, container: Element, ctx: TextContext, gridFit?: GridFit) {
  if (container.type === 'stickynote') {
    Object.assign(text, { baseFontSize: container.fontSize, fontFamily: container.fontFamily, strokeColor: container.strokeColor, opacity: container.opacity });
    fitStickyNote(text, container, ctx); return;
  }
  const box = unrotatedBounds(container);
  const factor = container.type === 'diamond' ? .5 : container.type === 'ellipse' ? Math.SQRT1_2 : 1;
  const padding = 16;
  const fit = (size: number, needed: number) => {
    const next = Math.max(size, needed);
    // The tolerance keeps floating point noise from adding a whole cell.
    return gridFit === 'all' || gridFit === 'grown' && needed > size ? Math.ceil(next / GRID_SIZE - 1e-6) * GRID_SIZE : next;
  };
  const width = fit(box.width, (text.fontSize + padding * 2) / factor);
  text.textWidth = Math.max(8, width * factor - padding * 2);
  const measured = layout(text, ctx);
  const height = fit(box.height, (measured.height + padding * 2) / factor);
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  // Grow along the shape's own axes so rotated labels keep their top edge anchored.
  const next = rotatePoint({ x: center.x + (width - box.width) / 2, y: center.y + (height - box.height) / 2 }, center, container.angle);
  Object.assign(container, { x: next.x - width / 2, y: next.y - height / 2, width, height });
  const innerHeight = height * factor - padding * 2;
  const offsetY = text.verticalAlign === 'top' ? -innerHeight / 2 + measured.contentHeight / 2 : text.verticalAlign === 'bottom' ? innerHeight / 2 - measured.contentHeight / 2 : 0;
  const textCenter = rotatePoint({ x: next.x, y: next.y + offsetY }, next, container.angle);
  Object.assign(text, { width: measured.width, height: measured.contentHeight, x: textCenter.x - measured.width / 2, y: textCenter.y - measured.contentHeight / 2, angle: container.angle });
}

export function cellTextBox(text: Element, table: Table) {
  const key = parseCellId(text.id)?.key, position = key ? indexOfKey(table.table, key) : undefined;
  return position && (() => {
    const range = cellRange(table.table, position);
    return { range, box: rangeBox(table.table, range) };
  })();
}

/** Grows rows until every cell text fits, then places the texts inside their cells. */
export function fitTable(table: Table, texts: Element[], ctx: TextContext) {
  const measure = (text: Element) => {
    const cell = cellTextBox(text, table);
    if (!cell) return;
    text.textWidth = Math.max(8, Math.max(MIN_COLUMN_WIDTH, cell.box.width) - CELL_PADDING * 2);
    return { ...cell, measured: layout(text, ctx) };
  };
  for (const text of texts) {
    const cell = measure(text);
    if (!cell) continue;
    const needed = cell.measured.contentHeight + CELL_PADDING * 2;
    if (needed > cell.box.height + 1e-6) table.table.rows[cell.range.bottom].size += needed - cell.box.height;
  }
  syncTableSize(table);
  for (const text of texts) {
    const cell = measure(text);
    if (!cell) continue;
    const { box, measured } = cell, spare = box.height - CELL_PADDING * 2 - measured.contentHeight;
    const offsetY = text.verticalAlign === 'top' ? -spare / 2 : text.verticalAlign === 'bottom' ? spare / 2 : 0;
    const center = tableWorldPoint(table, { x: box.x + box.width / 2, y: box.y + box.height / 2 + offsetY });
    Object.assign(text, { width: measured.width, height: measured.contentHeight, x: center.x - measured.width / 2, y: center.y - measured.contentHeight / 2, angle: table.angle });
  }
}

/** The smallest height a row can take before its text no longer fits. */
export function rowMinimum(table: Table, texts: Element[], row: number, ctx: TextContext) {
  return texts.reduce((minimum, text) => {
    const cell = cellTextBox(text, table);
    // A merge that also covers the next row keeps its height while the line between them moves.
    if (!cell || row < cell.range.top || row > cell.range.bottom || cell.range.bottom > row) return minimum;
    const others = cell.box.height - table.table.rows[row].size;
    return Math.max(minimum, layout(text, ctx).contentHeight + CELL_PADDING * 2 - others);
  }, MIN_ROW_HEIGHT);
}

export function fitTables(elements: Element[], ctx: TextContext) {
  const tables = elements.filter(isTable);
  if (!tables.length) return;
  const texts = new Map<string, Element[]>();
  for (const element of elements) if (isCellText(element)) {
    const list = texts.get(element.containerId!);
    if (list) list.push(element); else texts.set(element.containerId!, [element]);
  }
  for (const table of tables) fitTable(table, texts.get(table.id) ?? [], ctx);
}

export function fitBoundLabels(elements: Element[], ctx: TextContext, gridFit?: GridFit) {
  for (const text of elements) if (boundLabel(text) && (text.text || !text.numberBlock)) {
    const container = elements.find(element => element.id === text.containerId);
    if (container && textContainer(container)) fitBoundText(text, container, ctx, gridFit);
  }
  fitTables(elements, ctx);
}
