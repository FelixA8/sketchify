import {
  assignFormulaName, bindFormula, displayNumber, editFormula, formatFormulaResult, formulaNames, formulaOwner, isNumberBlock,
  numericValue, pageFormulaResults, replaceFormulaText, validFormulaName, type FormulaReference, type NumberBlockData,
} from '../formulas';
import { renderFormulaText, singleFormulaRange } from '../formula-text';
import { textContainer } from '../bound-text';
import { createElement, uid } from '../scene';
import { rangeMarks } from '../text';
import type { Element } from '../types';
import { cellAddress, cellId, cellRange, isTable, keyAt, type CellIndex, type Table } from '../table';
import type { Controller } from './controller';
import type { PickedFormulaName, State } from './store';
import { snapshot } from './store';

export function referenceRange(input: string, start: number, end = start, first = 1, last = input.length) {
  start = Math.min(last, Math.max(first, start));
  end = Math.min(last, Math.max(start, end));
  const prefix = input.slice(first, start);
  const quotes = prefix.match(/"/g)?.length ?? 0;
  if (quotes % 2) return;
  if (start !== end) return { start, end, query: input.slice(start, end) };
  // A cell address such as `table_1.A1:A3` is one reference, so the dot and colon do not split it.
  const before = prefix.match(/[a-z][a-z0-9_]*(?:[.:][a-z0-9_]*)*$/i)?.[0] ?? '';
  const after = input.slice(start, last).match(/^[a-z0-9_]*(?:[.:][a-z0-9_]+)*/i)?.[0] ?? '';
  return { start: start - before.length, end: end + after.length, query: before };
}

export const referenceName = (element: Element) => element.numberBlock?.name ?? element.table?.name ?? '';

export function formulaSuggestions(s: State) {
  const editing = s.editing, draft = editing?.formula;
  if (!editing || !draft || draft.picked) return [];
  const range = referenceRange(editing.element.text, draft.start, draft.end, draft.inline && draft.inline.start + 2, draft.inline && draft.inline.end - 1);
  if (!range) return [];
  const { query } = range;
  return s.elements.filter(element => (isNumberBlock(element) || isTable(element) && element.id !== editing.container?.id)
    && referenceName(element).toLowerCase().startsWith(query.toLowerCase())).slice(0, 8);
}

export function replaceDisplayedText(text: Element, value: string) {
  if (text.text === value) return false;
  const marks = rangeMarks(text.text, text.textSpans, 0, text.text.length);
  text.text = value;
  text.textSpans = value && Object.values(marks).some(Boolean) ? [{ start: 0, end: value.length, ...marks }] : [];
  return true;
}

export class NumberSession {
  constructor(private app: Controller) {}

  private suggestedName(owner: Element, label = '') {
    const s = this.app.state;
    const names = formulaNames(s.elements, owner.id);
    for (const choice of s.editing?.pickedNames?.values() ?? []) names.add(choice.name.toLowerCase());
    return assignFormulaName(label, names);
  }

  private setName(owner: Element, name: string) {
    const body = owner.type === 'text' ? owner : this.bodyOf(owner);
    const value = body?.formulaText ? '' : body?.text.trim() ?? '';
    owner.numberBlock = { input: numericValue(value) === null ? '' : value, references: [], ...owner.numberBlock, name, inline: true };
  }

  private bodyOf(shape: Element) {
    return this.app.state.elements.find(element => element.type === 'text' && element.containerId === shape.id);
  }

  rename(owner: Element, name: string) {
    const a = this.app, s = a.state;
    if (a.isLocked(owner)) return 'Unlock this item before changing its formula name.';
    if (!validFormulaName(name)) return 'Start the formula name with a letter. Use letters, digits, or underscores.';
    if (formulaNames(s.elements, owner.id).has(name.toLowerCase())) {
      return 'That formula name is already in use on this page.';
    }
    if (owner.numberBlock?.name === name) return '';
    this.setName(owner, name);
    const blocks = s.elements.filter(isNumberBlock);
    for (const block of blocks) {
      const data = block.numberBlock;
      if (data.references.some(ref => ref.targetId === owner.id)) Object.assign(data, editFormula(data.input, data.references, s.elements));
    }
    for (const element of s.elements) if (element.cell?.references.some(ref => ref.targetId === owner.id)) {
      Object.assign(element.cell, editFormula(element.cell.input, element.cell.references, s.elements, element.containerId!));
    }
    s.projectId ??= uid();
    a.commit();
    return '';
  }

  applyInput(text: Element, container: Element | undefined, references: FormulaReference[] | undefined, pickedNames?: Map<string, PickedFormulaName>, format?: NumberBlockData['format']) {
    const s = this.app.state, owner = container?.type === 'rectangle' ? container : text;
    const previous = owner.numberBlock;
    if (!references && !previous && !text.formulaText) return;
    const ownName = this.savePickedNames(references ?? text.formulaText?.references, pickedNames, owner.id);
    const isSingleFormula = text.formulaText && singleFormulaRange(text.formulaText.source.text);
    if (!references && !previous && !ownName && !isSingleFormula) {
      s.projectId ??= uid();
      return;
    }
    const data = {
      name: previous?.name ?? ownName ?? this.suggestedName(owner),
      input: references ? text.text.trimEnd() : !text.formulaText && numericValue(text.text.trim()) !== null ? text.text.trim() : '',
      references: [],
      inline: true as const,
      ...(format ? { format } : {}),
    };
    const bindings = bindFormula(data.input, [...s.elements.filter(element => element.id !== owner.id), { ...owner, numberBlock: data }], references);
    owner.numberBlock = { ...data, references: bindings };
    s.projectId ??= uid();
  }

  /** Names the items picked into a formula. Returns the name picked for the owner itself. */
  savePickedNames(references: FormulaReference[] | undefined, pickedNames: Map<string, PickedFormulaName> | undefined, ownerId: string) {
    const selected = new Set(references?.map(ref => ref.targetId));
    let ownName: string | undefined;
    for (const [sourceId, choice] of pickedNames ?? []) {
      if (!selected.has(choice.targetId)) continue;
      if (choice.targetId === ownerId) ownName = choice.name;
      else this.savePickedName(sourceId, choice);
    }
    return ownName;
  }

  bind(input: string, tableId?: string, references?: FormulaReference[]) {
    return bindFormula(input, this.app.state.elements, references, tableId);
  }

  private savePickedName(sourceId: string, choice: PickedFormulaName) {
    const s = this.app.state, source = s.elements.find(element => element.id === sourceId);
    if (!source) return;
    if (source.id === choice.targetId) { this.setName(source, choice.name); return; }

    const body = createElement('text', source.x, source.y, {
      fontSize: source.fontSize, fontFamily: source.fontFamily, strokeColor: source.strokeColor, opacity: source.opacity,
      textAlign: source.textAlign ?? 'center',
    });
    Object.assign(body, { id: choice.targetId, containerId: source.id, frameId: source.frameId, verticalAlign: source.verticalAlign ?? 'middle' });
    this.setName(body, choice.name);
    source.boundElements = [...(Array.isArray(source.boundElements) ? source.boundElements : []), { id: body.id, type: 'text' }];
    s.elements.push(body);
  }

  refresh() {
    const a = this.app, elements = a.state.elements;
    const blocks = elements.filter(isNumberBlock);
    const formulaTexts = elements.filter(element => element.type === 'text' && element.formulaText);
    const cells = elements.filter(element => element.cell);
    if (!blocks.length && !formulaTexts.length && !cells.length) return;
    const bodies = new Map(elements.flatMap(element => element.type === 'text' && element.containerId ? [[element.containerId, element] as const] : []));
    for (const block of blocks) if (block.type === 'rectangle' && block.numberBlock.input && !bodies.has(block.id)) {
      block.numberBlock.input = ''; block.numberBlock.references = [];
    }
    const results = pageFormulaResults(elements);
    for (const block of blocks) {
      const data = block.numberBlock, text = block.type === 'text' ? block : bodies.get(block.id);
      if (!text || text.formulaText || !data.input || !data.input.startsWith('=') && !data.format) continue;
      if (replaceDisplayedText(text, displayNumber(block, results.get(block.id))) && !text.containerId) a.measure(text);
    }
    for (const text of cells) {
      const result = results.get(text.id);
      if (result && replaceDisplayedText(text, formatFormulaResult(result, text.cell!.format))) a.measure(text);
    }
    for (const text of formulaTexts) {
      const ownResult = results.get(text.containerId ?? text.id) ?? results.get(text.id);
      const rendered = renderFormulaText(text.formulaText!, results, ownResult);
      if (text.text === rendered.text && JSON.stringify(text.textSpans) === JSON.stringify(rendered.textSpans)) continue;
      Object.assign(text, rendered);
      if (!text.containerId) a.measure(text);
    }
  }

  pick(source: Element) {
    const a = this.app, s = a.state, editing = s.editing, draft = editing?.formula;
    if (!draft) return;
    if (isTable(source)) {
      // A table suggestion starts an address that the user finishes, such as `table_1.B2`.
      this.insertReference(source.table.name + '.', null);
      return;
    }
    let choice = source.numberBlock && { name: source.numberBlock.name, targetId: source.id };
    if (!choice) {
      if (a.isLocked(source)) { a.toast('Unlock this item to give it a formula name.', true); return; }
      editing.pickedNames ??= new Map();
      choice = editing.pickedNames.get(source.id);
      if (!choice) {
        const shape = s.elements.find(element => element.id === source.containerId) ?? source;
        const name = this.suggestedName(source, shape.type === 'stickynote' ? 'sticky note' : shape.type);
        const targetId = source.type === 'rectangle' || source.type === 'text' ? source.id
          : editing.container?.id === source.id ? editing.id : uid();
        choice = { name, targetId };
        editing.pickedNames.set(source.id, choice);
      }
    }
    if (this.insertReference(choice.name, { targetId: choice.targetId }) !== undefined) s.numberHint = source.id;
  }

  private insertReference(name: string, target: { targetId: string; endId?: string } | null, from?: number) {
    const a = this.app, editing = a.state.editing, draft = editing?.formula;
    if (!editing || !draft) return;
    const field = a.text.editor, selection = field.captureSelection();
    const replaced = from === undefined
      ? referenceRange(field.model.text, selection.start, selection.end, draft.inline && draft.inline.start + 2, draft.inline && draft.inline.end - 1)
      : { start: from, end: selection.end };
    if (!replaced) return;
    const { start, end } = replaced;
    const references = replaceFormulaText(snapshot(editing.formulaData.references), start, end, name.length);
    a.get('text-editor').focus({ preventScroll: true });
    field.select(start, end);
    field.insert(name);
    const next = a.state.editing?.formula;
    if (!next) return;
    editing.formulaData.references = [...references, ...(target ? [{ start, end: start + name.length, ...target }] : [])].sort((left, right) => left.start - right.start);
    next.active = -1; if (target) next.picked = true; a.text.rememberFormula();
    return start;
  }

  /** Inserts the address of a cell or block of cells. Returns where it starts, so a drag can grow it. */
  pickCells(table: Table, from: CellIndex, to = from, start?: number) {
    const editing = this.app.state.editing;
    if (!editing?.formula) return;
    const data = table.table, range = cellRange(data, from, to);
    const first = { row: range.top, column: range.left }, last = { row: range.bottom, column: range.right };
    const merged = cellRange(data, from);
    // Dragging within one cell, including a merged one, stays a single address.
    const single = range.top === merged.top && range.left === merged.left && range.bottom === merged.bottom && range.right === merged.right;
    const prefix = table.id === editing.container?.id ? '' : data.name + '.';
    const id = (cell: CellIndex) => cellId(table.id, keyAt(data, cell.row, cell.column));
    return this.insertReference(prefix + cellAddress(first) + (single ? '' : ':' + cellAddress(last)), { targetId: id(first), ...(single ? {} : { endId: id(last) }) }, start);
  }

  sourceAt(element: Element) {
    const elements = this.app.state.elements, owner = formulaOwner(element, elements);
    if (owner.type === 'text' || owner.type === 'rectangle') return owner;
    if (textContainer(owner)) return this.bodyOf(owner) ?? owner;
  }
}
