// Pure table model: structure, geometry, merges, addresses and tab-separated text.
import type { Box, Element, Point } from './types';

export interface TableTrack { id: string; size: number }
export interface TableMerge { from: string; to: string }
export interface TableData {
  name: string;
  columns: TableTrack[];
  rows: TableTrack[];
  fills: Record<string, string>;
  merges: TableMerge[];
  textColor?: string;
}
export type Table = Element & { type: 'table'; table: TableData };
export type Axis = 'row' | 'column';
export interface CellIndex { row: number; column: number }
export interface CellRange { top: number; left: number; bottom: number; right: number }

export const TABLE_MAX_COLUMNS = 1024;
export const TABLE_MAX_ROWS = 1024;
export const COLUMN_WIDTH = 140;
export const ROW_HEIGHT = 44;
export const MIN_COLUMN_WIDTH = 32;
export const MIN_ROW_HEIGHT = 24;
export const CELL_PADDING = 8;
export const TABLE_FONT_SIZE = 20;

export const isTable = (element: Element): element is Table => element.type === 'table' && !!element.table;
export const isCellText = (element: Element) => element.type === 'text' && !!element.containerId && element.id.startsWith(element.containerId + ':');

const trackId = () => globalThis.crypto.randomUUID();
export const cellKey = (rowId: string, columnId: string) => `${rowId}.${columnId}`;
export const cellId = (tableId: string, key: string) => `${tableId}:${key}`;
export function parseCellId(id: string) {
  const colon = id.lastIndexOf(':'), dot = id.indexOf('.', colon + 1);
  if (colon < 1 || dot < 0) return;
  return { tableId: id.slice(0, colon), key: id.slice(colon + 1), rowId: id.slice(colon + 1, dot), columnId: id.slice(dot + 1) };
}
export const keyAt = (data: TableData, row: number, column: number) => cellKey(data.rows[row].id, data.columns[column].id);
export function indexOfKey(data: TableData, key: string): CellIndex | undefined {
  const [rowId, columnId] = key.split('.');
  const row = data.rows.findIndex(track => track.id === rowId), column = data.columns.findIndex(track => track.id === columnId);
  return row < 0 || column < 0 ? undefined : { row, column };
}

const tracks = (count: number, size: number): TableTrack[] => Array.from({ length: count }, () => ({ id: trackId(), size }));
export function createTableData(name: string, rows = 3, columns = 3): TableData {
  return { name, rows: tracks(rows, ROW_HEIGHT), columns: tracks(columns, COLUMN_WIDTH), fills: {}, merges: [] };
}

export const total = (list: TableTrack[]) => list.reduce((sum, track) => sum + track.size, 0);
export function offsets(list: TableTrack[]) {
  const result = [0];
  for (const track of list) result.push(result.at(-1)! + track.size);
  return result;
}

function rotate(point: Point, center: Point, angle: number): Point {
  const cos = Math.cos(angle), sin = Math.sin(angle), x = point.x - center.x, y = point.y - center.y;
  return { x: center.x + x * cos - y * sin, y: center.y + x * sin + y * cos };
}

/** Sizes the element to its tracks while its rotated top left corner stays in place. */
export function syncTableSize(table: Table) {
  const width = total(table.table.columns), height = total(table.table.rows);
  if (width === table.width && height === table.height) return;
  const old = { x: table.x + table.width / 2, y: table.y + table.height / 2 };
  const center = rotate({ x: old.x + (width - table.width) / 2, y: old.y + (height - table.height) / 2 }, old, table.angle);
  Object.assign(table, { x: center.x - width / 2, y: center.y - height / 2, width, height });
}

/** Stretches the tracks to a new overall size, keeping their proportions. */
export function scaleTracks(list: TableTrack[], size: number, minimum: number) {
  const current = total(list) || 1;
  for (const track of list) track.size = Math.max(minimum, track.size * size / current);
}

/** A point in table coordinates, with the rotation removed. */
export function tablePoint(table: Element, point: Point): Point {
  const local = rotate(point, { x: table.x + table.width / 2, y: table.y + table.height / 2 }, -table.angle);
  return { x: local.x - table.x, y: local.y - table.y };
}
export function tableWorldPoint(table: Element, point: Point): Point {
  return rotate({ x: table.x + point.x, y: table.y + point.y }, { x: table.x + table.width / 2, y: table.y + table.height / 2 }, table.angle);
}

export function mergeRanges(data: TableData): CellRange[] {
  return data.merges.flatMap(merge => {
    const from = indexOfKey(data, merge.from), to = indexOfKey(data, merge.to);
    return from && to ? [{ top: Math.min(from.row, to.row), left: Math.min(from.column, to.column), bottom: Math.max(from.row, to.row), right: Math.max(from.column, to.column) }] : [];
  });
}
const contains = (range: CellRange, row: number, column: number) => row >= range.top && row <= range.bottom && column >= range.left && column <= range.right;
const overlaps = (a: CellRange, b: CellRange) => a.top <= b.bottom && a.bottom >= b.top && a.left <= b.right && a.right >= b.left;
export const mergeAt = (data: TableData, row: number, column: number) => mergeRanges(data).find(range => contains(range, row, column));
/** The cell that holds the content at a position: itself, or the top left of its merge. */
export function ownerCell(data: TableData, row: number, column: number): CellIndex {
  const merge = mergeAt(data, row, column);
  return merge ? { row: merge.top, column: merge.left } : { row, column };
}
export function covered(data: TableData, row: number, column: number) {
  const owner = ownerCell(data, row, column);
  return owner.row !== row || owner.column !== column;
}

/** The rectangle around two cells, grown to include every merge it touches. */
export function cellRange(data: TableData, a: CellIndex, b: CellIndex = a): CellRange {
  const range = { top: Math.min(a.row, b.row), left: Math.min(a.column, b.column), bottom: Math.max(a.row, b.row), right: Math.max(a.column, b.column) };
  const merges = mergeRanges(data);
  for (let changed = true; changed;) {
    changed = false;
    for (const merge of merges) {
      if (!overlaps(range, merge) || merge.top >= range.top && merge.bottom <= range.bottom && merge.left >= range.left && merge.right <= range.right) continue;
      range.top = Math.min(range.top, merge.top); range.left = Math.min(range.left, merge.left);
      range.bottom = Math.max(range.bottom, merge.bottom); range.right = Math.max(range.right, merge.right);
      changed = true;
    }
  }
  return range;
}
export function rangeKeys(data: TableData, range: CellRange) {
  const keys: string[] = [];
  for (let row = range.top; row <= range.bottom; row++) for (let column = range.left; column <= range.right; column++) {
    if (!covered(data, row, column)) keys.push(keyAt(data, row, column));
  }
  return keys;
}

/** A box in table coordinates. */
export function rangeBox(data: TableData, range: CellRange): Box {
  const xs = offsets(data.columns), ys = offsets(data.rows);
  return { x: xs[range.left], y: ys[range.top], width: xs[range.right + 1] - xs[range.left], height: ys[range.bottom + 1] - ys[range.top] };
}
export const cellBox = (data: TableData, row: number, column: number) => rangeBox(data, cellRange(data, { row, column }));

function trackAt(list: TableTrack[], value: number) {
  let end = 0;
  for (let index = 0; index < list.length; index++) if (value < (end += list[index].size)) return index;
  return list.length - 1;
}
/** The cell under a world point, clamped to the table. */
export function cellAt(table: Table, point: Point): CellIndex {
  const local = tablePoint(table, point);
  return ownerCell(table.table, trackAt(table.table.rows, local.y), trackAt(table.table.columns, local.x));
}
export function insideTable(table: Table, point: Point) {
  const local = tablePoint(table, point);
  return local.x >= 0 && local.y >= 0 && local.x <= table.width && local.y <= table.height;
}

export const axisTracks = (data: TableData, axis: Axis) => axis === 'row' ? data.rows : data.columns;
export const axisLimit = (axis: Axis) => axis === 'row' ? TABLE_MAX_ROWS : TABLE_MAX_COLUMNS;

/** Adds a row or column before `index`. A merge that spans the position grows with it. */
export function insertTrack(data: TableData, axis: Axis, index: number) {
  const list = axisTracks(data, axis);
  if (list.length >= axisLimit(axis)) return false;
  const neighbor = list[Math.min(list.length - 1, Math.max(0, index - 1))];
  list.splice(index, 0, { id: trackId(), size: neighbor.size });
  return true;
}

/** Removes a row or column and returns the keys of the cells that disappeared. */
export function removeTrack(data: TableData, axis: Axis, index: number): string[] | null {
  const list = axisTracks(data, axis);
  if (list.length < 2 || !list[index]) return null;
  const removed = axis === 'row'
    ? data.columns.map(column => cellKey(list[index].id, column.id))
    : data.rows.map(row => cellKey(row.id, list[index].id));
  const ranges = mergeRanges(data);
  const merges = ranges.flatMap(range => {
    const next = { ...range }, [start, end] = axis === 'row' ? ['top', 'bottom'] as const : ['left', 'right'] as const;
    if (index < next[start]) { next[start]--; next[end]--; }
    else if (index <= next[end]) next[end]--;
    return next[end] < next[start] || next.top === next.bottom && next.left === next.right ? [] : [next];
  });
  list.splice(index, 1);
  data.merges = merges.map(range => ({ from: keyAt(data, range.top, range.left), to: keyAt(data, range.bottom, range.right) }));
  for (const key of removed) delete data.fills[key];
  return removed;
}

export function canMoveTrack(data: TableData, axis: Axis, index: number, delta: -1 | 1) {
  const list = axisTracks(data, axis), target = index + delta;
  if (!list[index] || !list[target]) return false;
  return mergeRanges(data).every(range => {
    const [start, end] = axis === 'row' ? [range.top, range.bottom] : [range.left, range.right];
    // Swapping is safe only when both tracks sit inside the merge or both sit outside it.
    return (index >= start && index <= end) === (target >= start && target <= end);
  });
}
export function moveTrack(data: TableData, axis: Axis, index: number, delta: -1 | 1) {
  if (!canMoveTrack(data, axis, index, delta)) return false;
  const merges = mergeRanges(data), list = axisTracks(data, axis);
  [list[index], list[index + delta]] = [list[index + delta], list[index]];
  // Merges keep their position; their corner cells may have changed places.
  data.merges = merges.map(range => ({ from: keyAt(data, range.top, range.left), to: keyAt(data, range.bottom, range.right) }));
  return true;
}

export function equalizeTracks(data: TableData, axis: Axis) {
  const list = axisTracks(data, axis), size = total(list) / list.length;
  for (const track of list) track.size = size;
}

/** Merges a range and returns the keys whose content is no longer shown. */
export function mergeCells(data: TableData, range: CellRange): string[] {
  if (range.top === range.bottom && range.left === range.right) return [];
  const keys = rangeKeys(data, range);
  data.merges = mergeRanges(data).filter(merge => !overlaps(merge, range))
    .map(merge => ({ from: keyAt(data, merge.top, merge.left), to: keyAt(data, merge.bottom, merge.right) }));
  data.merges.push({ from: keyAt(data, range.top, range.left), to: keyAt(data, range.bottom, range.right) });
  const anchor = keyAt(data, range.top, range.left);
  return keys.filter(key => key !== anchor);
}
export function unmergeCells(data: TableData, range: CellRange) {
  data.merges = mergeRanges(data).filter(merge => !overlaps(merge, range))
    .map(merge => ({ from: keyAt(data, merge.top, merge.left), to: keyAt(data, merge.bottom, merge.right) }));
}

/** Grid lines as [x1, y1, x2, y2] in table coordinates, broken where cells are merged. */
export function gridSegments(data: TableData): [number, number, number, number][] {
  const xs = offsets(data.columns), ys = offsets(data.rows), merges = mergeRanges(data);
  const segments: [number, number, number, number][] = [];
  const scan = (axis: Axis) => {
    const lines = axis === 'row' ? ys : xs, spans = axis === 'row' ? xs : ys;
    for (let line = 0; line < lines.length; line++) {
      const breaks = merges.filter(range => axis === 'row'
        ? line > range.top && line <= range.bottom
        : line > range.left && line <= range.right);
      if (!breaks.length) {
        segments.push(axis === 'row' ? [0, lines[line], spans.at(-1)!, lines[line]] : [lines[line], 0, lines[line], spans.at(-1)!]);
        continue;
      }
      let start = -1;
      for (let span = 0; span < spans.length; span++) {
        const open = span < spans.length - 1 && !breaks.some(range => axis === 'row'
          ? span >= range.left && span <= range.right
          : span >= range.top && span <= range.bottom);
        if (open && start < 0) start = span;
        else if (!open && start >= 0) {
          segments.push(axis === 'row' ? [spans[start], lines[line], spans[span], lines[line]] : [lines[line], spans[start], lines[line], spans[span]]);
          start = -1;
        }
      }
    }
  };
  scan('row'); scan('column');
  return segments;
}

export function columnName(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : columnName(Math.floor(index / 26) - 1) + columnName(index % 26);
}
export function columnIndex(name: string) {
  return [...name.toUpperCase()].reduce((value, letter) => value * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}
export const cellAddress = ({ row, column }: CellIndex) => columnName(column) + (row + 1);

export function toTSV(rows: string[][]) {
  return rows.map(row => row.map(value => /[\t\n"]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value).join('\t')).join('\n');
}
export function parseTSV(text: string): string[][] {
  const rows: string[][] = [[]];
  let value = '', quoted = false, start = true;
  const source = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char !== '"') value += char;
      else if (source[index + 1] === '"') { value += '"'; index++; }
      else quoted = false;
    } else if (char === '"' && start) quoted = true;
    else if (char === '\t' || char === '\n') {
      rows.at(-1)!.push(value); value = ''; start = true;
      if (char === '\n') rows.push([]);
      continue;
    } else value += char;
    start = false;
  }
  rows.at(-1)!.push(value);
  return rows;
}

const idPattern = /^[\w-]{1,36}$/;
/** Imported and shared tables are untrusted. Returns undefined when the structure is unusable. */
export function readTableData(value: unknown): TableData | undefined {
  if (!value || typeof value !== 'object') return;
  const raw = value as Partial<TableData>;
  const read = (list: unknown, limit: number, minimum: number, fallback: number) => {
    if (!Array.isArray(list) || !list.length || list.length > limit) return;
    const seen = new Set<string>(), result: TableTrack[] = [];
    for (const track of list) {
      if (!track || typeof track.id !== 'string' || !idPattern.test(track.id) || seen.has(track.id)) return;
      seen.add(track.id);
      result.push({ id: track.id, size: Number.isFinite(track.size) ? Math.max(minimum, Math.min(2000, track.size)) : fallback });
    }
    return result;
  };
  const columns = read(raw.columns, TABLE_MAX_COLUMNS, MIN_COLUMN_WIDTH, COLUMN_WIDTH);
  const rows = read(raw.rows, TABLE_MAX_ROWS, MIN_ROW_HEIGHT, ROW_HEIGHT);
  if (!columns || !rows) return;
  const data: TableData = {
    name: typeof raw.name === 'string' && /^[a-z][a-z0-9_]{0,63}$/i.test(raw.name) ? raw.name : '',
    columns, rows, fills: {}, merges: [],
  };
  const isColor = (color: unknown): color is string => typeof color === 'string' && /^#[\da-f]{3,8}$/i.test(color);
  if (isColor(raw.textColor)) data.textColor = raw.textColor;
  if (raw.fills && typeof raw.fills === 'object') for (const [key, color] of Object.entries(raw.fills)) {
    if (isColor(color) && indexOfKey(data, key)) data.fills[key] = color;
  }
  if (Array.isArray(raw.merges)) for (const merge of raw.merges.slice(0, 1000)) {
    const from = typeof merge?.from === 'string' && indexOfKey(data, merge.from), to = typeof merge?.to === 'string' && indexOfKey(data, merge.to);
    if (!from || !to) continue;
    const range = { top: Math.min(from.row, to.row), left: Math.min(from.column, to.column), bottom: Math.max(from.row, to.row), right: Math.max(from.column, to.column) };
    if (range.top === range.bottom && range.left === range.right || mergeRanges(data).some(other => overlaps(other, range))) continue;
    data.merges.push({ from: merge.from, to: merge.to });
  }
  return data;
}
