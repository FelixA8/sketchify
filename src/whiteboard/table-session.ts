// Table commands: cell selection, structure changes, merges, styling and spreadsheet text.
import { createElement, uid } from '../scene';
import { assignTableName, formulaNames, validFormulaName, type FormulaReference } from '../formulas';
import { cellTextBox } from '../bound-text';
import {
  axisTracks, cellId, cellRange, createTableData, equalizeTracks, indexOfKey, insertTrack, isCellText, isTable,
  keyAt, mergeAt, mergeCells, moveTrack, ownerCell, parseCellId, parseTSV, rangeKeys, removeTrack, syncTableSize, toTSV, total, unmergeCells,
  CELL_PADDING, MIN_COLUMN_WIDTH, MIN_ROW_HEIGHT, TABLE_MAX_COLUMNS, TABLE_MAX_ROWS,
  type Axis, type CellIndex, type CellRange, type Table,
} from '../table';
import { layout } from '../text';
import type { Element, Mark, Point, Style } from '../types';
import { rangeMarks, markRange } from '../text';
import type { Controller } from './controller';
import { snapshot, type State } from './store';

const MAX_PASTED_CELLS = 10_000;
const MAX_CELL_TEXT_LENGTH = 10_000;

export interface ActiveCells { table: Table; anchor: CellIndex; focus: CellIndex; range: CellRange }

/** The selected cells, valid only while their table is the single selection. */
export function activeCells(s: State): ActiveCells | undefined {
  const selection = s.tableSelection;
  if (!selection || s.editing || s.selected.size !== 1 || !s.selected.has(selection.tableId)) return;
  const table = s.elements.find(element => element.id === selection.tableId);
  if (!table || !isTable(table)) return;
  const anchor = indexOfKey(table.table, selection.anchor), focus = indexOfKey(table.table, selection.focus);
  if (!anchor || !focus) return;
  return { table, anchor, focus, range: cellRange(table.table, anchor, focus) };
}

const REFERENCE_FIELDS = ['numberBlock', 'cell', 'formulaText'] as const;

/** Runs `visit` on every formula reference held by these elements. */
function forEachReference(elements: Element[], visit: (ref: FormulaReference, element: Element, field: typeof REFERENCE_FIELDS[number], index: number) => void) {
  for (const element of elements) {
    for (const field of REFERENCE_FIELDS) element[field]?.references.forEach((ref, index) => visit(ref, element, field, index));
  }
}

export class TableSession {
  constructor(private app: Controller) {}

  table(id: string) {
    const element = this.app.state.elements.find(element => element.id === id);
    return element && isTable(element) ? element : undefined;
  }
  /** The table an element belongs to: itself, or the one holding the cell text. */
  owner(element: Element | undefined) {
    if (!element) return;
    return isTable(element) ? element : isCellText(element) ? this.table(element.containerId!) : undefined;
  }
  texts(table: Table) {
    return new Map(this.app.state.elements.filter(element => element.containerId === table.id && isCellText(element))
      .map(element => [parseCellId(element.id)!.key, element]));
  }
  text(table: Table, { row, column }: CellIndex) {
    const id = cellId(table.id, keyAt(table.table, row, column));
    return this.app.state.elements.find(element => element.id === id);
  }
  create(point: Point): Element {
    const s = this.app.state;
    const { strokeColor, strokeWidth, strokeStyle, roughness, opacity, fontFamily, backgroundColor, fillStyle } = s.style;
    const element = createElement('table', point.x, point.y, { strokeColor, strokeWidth, strokeStyle, roughness, opacity, fontFamily, backgroundColor, fillStyle });
    element.table = createTableData(assignTableName(formulaNames(s.elements)));
    return element;
  }

  select(table: Table, anchor: CellIndex, focus = anchor) {
    const s = this.app.state, key = (index: CellIndex) => keyAt(table.table, index.row, index.column);
    s.selected = new Set([table.id]);
    s.tableSelection = { tableId: table.id, anchor: key(ownerCell(table.table, anchor.row, anchor.column)), focus: key(ownerCell(table.table, focus.row, focus.column)) };
  }

  /** Moves the cell selection by one step, skipping over merged cells. */
  move(rows: number, columns: number, extend = false) {
    const active = activeCells(this.app.state);
    if (!active) return;
    const { table, anchor, focus } = active, data = table.table;
    const merge = mergeAt(data, focus.row, focus.column);
    const row = Math.max(0, Math.min(data.rows.length - 1, rows > 0 && merge ? merge.bottom + 1 : focus.row + rows));
    const column = Math.max(0, Math.min(data.columns.length - 1, columns > 0 && merge ? merge.right + 1 : focus.column + columns));
    const next = ownerCell(data, row, column);
    this.select(table, extend ? anchor : next, next);
  }

  /** Tab order: along the row, then down. Tabbing past the last cell adds a row. */
  advance(step: 1 | -1) {
    const active = activeCells(this.app.state);
    if (!active) return;
    const { table, focus } = active, data = table.table;
    const merge = mergeAt(data, focus.row, focus.column);
    let { row, column } = focus;
    if (step > 0 && merge) column = merge.right;
    do {
      column += step;
      if (column >= data.columns.length) { column = 0; row++; }
      else if (column < 0) { column = data.columns.length - 1; row--; }
      if (row < 0) return;
      if (row >= data.rows.length && !this.insert(table, 'row', data.rows.length)) return;
    } while (keyAt(data, ownerCell(data, row, column).row, ownerCell(data, row, column).column) !== keyAt(data, row, column));
    this.select(table, { row, column });
  }

  edit(replacement?: string) {
    const active = activeCells(this.app.state);
    if (!active) return;
    this.app.text.editCell(active.table, active.focus);
    if (replacement !== undefined && this.app.state.editing) {
      const editor = this.app.text.editor;
      editor.select(0, editor.model.text.length);
      editor.insert(replacement);
    }
  }

  private removeTexts(table: Table, keys: Iterable<string>) {
    const s = this.app.state, ids = new Set([...keys].map(key => cellId(table.id, key)));
    s.elements = s.elements.filter(element => !ids.has(element.id));
    if (Array.isArray(table.boundElements)) table.boundElements = table.boundElements.filter(bound => !ids.has(bound.id));
    // The filter replaces the array, so later lookups must read the table from it again.
    const current = this.table(table.id);
    if (current) current.boundElements = table.boundElements;
  }

  private editableTable(id: string) {
    const table = this.table(id);
    return table && !this.app.isLocked(table) ? table : undefined;
  }

  private finishStructure(tableId: string) {
    const table = this.table(tableId)!;
    syncTableSize(table);
    this.app.respellPages();
    this.app.commit();
  }

  insert(table: Table, axis: Axis, index: number) {
    const current = this.editableTable(table.id);
    if (!current) return false;
    if (!insertTrack(current.table, axis, index)) {
      this.app.toast(`A table can have up to ${axis === 'row' ? TABLE_MAX_ROWS + ' rows' : TABLE_MAX_COLUMNS + ' columns'}.`, true);
      return false;
    }
    this.finishStructure(table.id);
    return true;
  }

  /** Removes rows or columns. References shrink their ranges, or become `#REF`. */
  remove(table: Table, axis: Axis, from: number, to = from) {
    let current = this.editableTable(table.id);
    if (!current || to - from + 1 >= axisTracks(current.table, axis).length) return;
    const removed: string[] = [];
    for (let index = to; index >= from; index--) {
      this.shrinkRanges(current, axis, index);
      removed.push(...removeTrack(current.table, axis, index) ?? []);
    }
    this.removeTexts(current, removed);
    current = this.table(table.id)!;
    this.app.state.tableSelection = null;
    // The hovered grid line may no longer exist. Inserts keep it, so + stays under the pointer.
    this.app.state.tableHover = null;
    this.finishStructure(current.id);
  }

  private shrinkRanges(table: Table, axis: Axis, removed: number) {
    const data = table.table, track = axisTracks(data, axis)[removed];
    const position = (id: string) => {
      const cell = parseCellId(id);
      if (!cell || cell.tableId !== table.id) return;
      const row = cell.rowId === '*' ? -1 : data.rows.findIndex(item => item.id === cell.rowId);
      return { row, column: data.columns.findIndex(item => item.id === cell.columnId), id: cell };
    };
    const s = this.app.state;
    const shrink = (ref: FormulaReference) => {
      if (!ref.endId || !ref.targetId) return;
      for (const key of ['targetId', 'endId'] as const) {
        const end = position(ref[key]!), other = position(ref[key === 'targetId' ? 'endId' : 'targetId']!);
        if (!end || !other) continue;
        const own = axis === 'row' ? end.row : end.column, opposite = axis === 'row' ? other.row : other.column;
        if (own !== removed || opposite === removed) continue;
        const next = axisTracks(data, axis)[removed + Math.sign(opposite - removed)];
        if (!next || next.id === track.id) continue;
        const { rowId, columnId } = end.id;
        ref[key] = cellId(table.id, `${axis === 'row' ? next.id : rowId}.${axis === 'column' ? next.id : columnId}`);
      }
    };
    forEachReference(s.elements, ref => { if (ref.pageId === undefined || ref.pageId === s.activePageId) shrink(ref); });
    for (const page of s.pages) if (page.id !== s.activePageId) forEachReference(page.elements, (ref, element, field, index) => {
      if (ref.pageId !== s.activePageId) return;
      const from = { targetId: ref.targetId, endId: ref.endId };
      shrink(ref);
      if (ref.targetId !== from.targetId || ref.endId !== from.endId) {
        this.app.linked.push({ pageId: page.id, elementId: element.id, field, index, from, to: { targetId: ref.targetId, endId: ref.endId } });
      }
    });
  }

  moveTrack(table: Table, axis: Axis, index: number, delta: -1 | 1) {
    const current = this.editableTable(table.id);
    if (current && moveTrack(current.table, axis, index, delta)) this.finishStructure(current.id);
  }

  equalize(table: Table, axis: Axis) {
    const current = this.editableTable(table.id);
    if (!current) return;
    equalizeTracks(current.table, axis);
    this.finishStructure(current.id);
  }

  /** Shrinks or widens one row or column to fit its text. */
  fitContent(table: Table, axis: Axis, index: number) {
    const current = this.editableTable(table.id);
    if (!current) return;
    let size = 0;
    for (const text of this.texts(current).values()) {
      const cell = cellTextBox(text, current);
      if (!cell) continue;
      const { range } = cell;
      const [start, end] = axis === 'row' ? [range.top, range.bottom] : [range.left, range.right];
      if (start !== index || end !== index) continue;
      const measured = axis === 'column' ? layout({ ...snapshot(text), textWidth: undefined }, this.app.ctx) : layout(text, this.app.ctx);
      size = Math.max(size, (axis === 'column' ? measured.width + 1 : measured.contentHeight) + CELL_PADDING * 2);
    }
    const minimum = axis === 'column' ? MIN_COLUMN_WIDTH : MIN_ROW_HEIGHT;
    axisTracks(current.table, axis)[index].size = Math.ceil(Math.max(minimum, size));
    this.finishStructure(current.id);
  }

  merge() {
    const active = activeCells(this.app.state);
    if (!active || this.app.isLocked(active.table)) return;
    const { table, range } = active;
    const removed = mergeCells(table.table, range);
    this.removeTexts(table, removed);
    const current = this.table(table.id)!;
    this.select(current, { row: range.top, column: range.left });
    this.finishStructure(current.id);
  }
  unmerge() {
    const active = activeCells(this.app.state);
    if (!active || this.app.isLocked(active.table)) return;
    unmergeCells(active.table.table, active.range);
    this.finishStructure(active.table.id);
  }

  clear() {
    const active = activeCells(this.app.state);
    if (!active || this.app.isLocked(active.table)) return;
    this.removeTexts(active.table, rangeKeys(active.table.table, active.range));
    this.app.commit();
  }

  copyText() {
    const active = activeCells(this.app.state);
    if (!active) return '';
    const { table, range } = active, texts = this.texts(table), rows: string[][] = [];
    for (let row = range.top; row <= range.bottom; row++) {
      rows.push([]);
      for (let column = range.left; column <= range.right; column++) rows.at(-1)!.push(texts.get(keyAt(table.table, row, column))?.text ?? '');
    }
    return toTSV(rows);
  }

  private newText(table: Table, id: string, value: string) {
    const text = createElement('text', table.x, table.y, this.textStyle(table));
    Object.assign(text, { id, text: value, containerId: table.id, verticalAlign: table.verticalAlign ?? 'middle', frameId: table.frameId, groupIds: snapshot(table.groupIds) });
    return text;
  }
  textStyle(table: Table): Partial<Style> {
    return { fontSize: table.fontSize, fontFamily: table.fontFamily, strokeColor: table.table.textColor ?? table.strokeColor, opacity: table.opacity, textAlign: table.textAlign ?? 'center' };
  }
  /** Pastes spreadsheet text at the selected cell, or as a new table. Returns false when the text is not tabular. */
  paste(value: string, point?: Point) {
    const a = this.app, s = a.state, active = activeCells(s);
    if (!active && !value.includes('\t')) return false;
    if (active && a.isLocked(active.table)) return true;

    const start = active ? { row: active.range.top, column: active.range.left } : { row: 0, column: 0 };
    const reject = (message: string) => { a.toast(message, true); return true; };
    const rows = parseTSV(value);
    const endRow = start.row + rows.length;
    if (endRow > TABLE_MAX_ROWS) return reject(`Paste would extend past the ${TABLE_MAX_ROWS}-row limit.`);
    let width = 0, nonEmpty = 0;
    for (const row of rows) {
      width = Math.max(width, row.length);
      if (start.column + width > TABLE_MAX_COLUMNS) return reject(`Paste would extend past the ${TABLE_MAX_COLUMNS}-column limit.`);
      for (const cell of row) {
        if (cell.length > MAX_CELL_TEXT_LENGTH) return reject('A pasted cell exceeds the 10,000-character limit.');
        if (cell && ++nonEmpty > MAX_PASTED_CELLS) return reject('Paste up to 10,000 non-empty cells at a time.');
      }
    }
    const endColumn = start.column + width;
    const previousRows = active?.table.table.rows.length ?? 0;
    const previousColumns = active?.table.table.columns.length ?? 0;
    let table = active?.table;
    if (!table) {
      const element = this.create(point ?? a.world(a.width / 2, a.height / 2));
      const data = element.table!;
      Object.assign(data, createTableData(data.name, rows.length, width));
      Object.assign(element, { width: total(data.columns), height: total(data.rows) });
      if (!point) { element.x -= element.width / 2; element.y -= element.height / 2; }
      s.elements.push(element);
      table = this.table(element.id)!;
    }
    const data = table.table;
    while (data.rows.length < endRow) insertTrack(data, 'row', data.rows.length);
    while (data.columns.length < endColumn) insertTrack(data, 'column', data.columns.length);
    syncTableSize(table);

    const existing = active ? this.texts(table) : new Map<string, Element>();
    const removed: string[] = [], added: Element[] = [];
    for (const [rowOffset, row] of rows.entries()) for (const [columnOffset, cell] of row.entries()) {
      const rowIndex = start.row + rowOffset, columnIndex = start.column + columnOffset;
      if (!cell && (!existing.size || rowIndex >= previousRows || columnIndex >= previousColumns)) continue;
      const key = keyAt(data, rowIndex, columnIndex), text = existing.get(key);
      if (!cell && !text) continue;
      const owner = ownerCell(data, rowIndex, columnIndex);
      if (owner.row !== rowIndex || owner.column !== columnIndex) continue;
      if (!cell) { removed.push(key); continue; }
      const entry = text ?? this.newText(table, cellId(table.id, key), cell);
      Object.assign(entry, { text: cell, textSpans: [] });
      delete entry.cell;
      if (cell.startsWith('=')) entry.cell = { input: cell, references: a.numbers.bind(cell, table.id) };
      if (!text) added.push(entry);
    }
    if (removed.length) this.removeTexts(table, removed);
    if (added.length) {
      const current = this.table(table.id)!;
      const bindings = Array.isArray(current.boundElements) ? current.boundElements : [];
      current.boundElements = [...bindings, ...added.map(({ id }) => ({ id, type: 'text' }))];
      for (const text of added) s.elements.push(text);
    }
    this.select(table, start, { row: endRow - 1, column: endColumn - 1 });
    if (!active) { s.tableSelection = null; s.tool = 'selection'; }
    a.commit();
    return true;
  }

  private selectedTexts(table: Table) {
    const active = activeCells(this.app.state), texts = this.texts(table);
    if (!active || active.table.id !== table.id) return [...texts.values()];
    return rangeKeys(table.table, active.range).flatMap(key => texts.get(key) ?? []);
  }

  /** Stroke settings style the grid; fill and text settings apply to the selected cells, or the whole table. */
  applyStyle<K extends keyof Style>(table: Table, property: K, value: Style[K]) {
    if (this.app.isLocked(table)) return;
    const edited = this.app.state.editing?.id;
    // While a cell is being edited, its fill is the only setting that reaches the table.
    const active = activeCells(this.app.state), position = edited ? indexOfKey(table.table, parseCellId(edited)!.key) : undefined;
    const cells = active?.table.id === table.id ? active : position ? { range: cellRange(table.table, position) } : undefined;
    const texts = this.selectedTexts(table);
    if (property === 'backgroundColor') {
      if (cells) for (const key of rangeKeys(table.table, cells.range)) {
        if (value === 'transparent') delete table.table.fills[key];
        else table.table.fills[key] = value as string;
      } else {
        table.backgroundColor = value as string;
        table.table.fills = {};
      }
      return;
    }
    if (property === 'fontSize' || property === 'fontFamily') {
      for (const text of texts) Object.assign(text, { [property]: value });
      if (!cells) Object.assign(table, { [property]: value });
      return;
    }
    Object.assign(table, { [property]: snapshot(value) });
    if (property === 'opacity') for (const text of this.texts(table).values()) text.opacity = value as number;
  }
  setTextColor(table: Table, color: string) {
    if (this.app.isLocked(table)) return;
    for (const text of this.selectedTexts(table)) text.strokeColor = color;
    if (activeCells(this.app.state)?.table.id !== table.id) table.table.textColor = color;
    this.app.commit();
  }
  setAlignment(table: Table, property: 'textAlign' | 'verticalAlign', value: string) {
    if (this.app.isLocked(table)) return;
    for (const text of this.selectedTexts(table)) Object.assign(text, { [property]: value });
    if (activeCells(this.app.state)?.table.id !== table.id) Object.assign(table, { [property]: value });
  }
  toggleMark(mark: Exclude<Mark, 'link'>) {
    const active = activeCells(this.app.state);
    if (!active || this.app.isLocked(active.table)) return;
    const texts = this.selectedTexts(active.table);
    const on = !texts.every(text => rangeMarks(text.text, text.textSpans, 0, text.text.length)[mark]);
    for (const text of texts) text.textSpans = markRange(text.text, text.textSpans, 0, text.text.length, mark, on);
    this.app.commit();
  }

  rename(table: Table, name: string) {
    const a = this.app;
    if (a.isLocked(table)) return 'Unlock this item before renaming it.';
    if (!validFormulaName(name)) return 'Start the table name with a letter. Use letters, digits, or underscores.';
    if (formulaNames(a.state.elements, table.id).has(name.toLowerCase())) return 'That formula name is already in use on this page.';
    if (table.table.name === name) return '';
    table.table.name = name;
    a.respellPages();
    a.state.projectId ??= uid();
    a.commit();
    return '';
  }
}
