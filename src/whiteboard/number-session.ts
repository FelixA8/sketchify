import {
  assignFormulaName, bindFormula, displayNumber, formatFormulaResult, formulaNames, formulaOwner, isNumberBlock,
  numericValue, pageFormulaResults, quoteSheet, replaceFormulaText, usesOtherPages, validFormulaName, type FormulaReference, type NumberBlockData,
} from '../formulas';
import { renderFormulaText, singleFormulaRange } from '../formula-text';
import { textContainer } from '../bound-text';
import { createElement, uid } from '../scene';
import { rangeMarks } from '../text';
import type { Element } from '../types';
import { cellAddress, cellId, cellRange, isCellText, isTable, keyAt, type CellIndex, type Table } from '../table';
import type { Controller } from './controller';
import type { PickedFormulaName, State } from './store';
import { snapshot } from './store';
import { workbook } from './project';
import { clearLayerName, elementKey } from './layers';

export function referenceRange(input: string, start: number, end = start, first = 1, last = input.length) {
  start = Math.min(last, Math.max(first, start));
  end = Math.min(last, Math.max(start, end));
  const prefix = input.slice(first, start);
  const quotes = prefix.match(/"/g)?.length ?? 0;
  if (quotes % 2) return;
  if (start !== end) return { start, end, query: input.slice(start, end) };
  // A cell address such as `table_1.A1:A3` is one reference, so the dot and colon do not split it.
  // A page name, quoted or not, stays with the reference it leads, as in `'Q1 Sales'!B2`.
  const before = prefix.match(/(?:(?:'(?:[^']|'')*'|[a-z_][a-z0-9_]*)!(?:[a-z][a-z0-9_]*(?:[.:][a-z0-9_]*)*)?|(?<![a-z0-9_])'[^'!]*|[a-z][a-z0-9_]*(?:[.:][a-z0-9_]*)*)$/i)?.[0] ?? '';
  const after = input.slice(start, last).match(/^[a-z0-9_]*(?:[.:!][a-z0-9_]+)*/i)?.[0] ?? '';
  return { start: start - before.length, end: end + after.length, query: before };
}

export const referenceName = (element: Element) => element.numberBlock?.name ?? element.table?.name ?? '';

export function componentUsesFormulaName(element: Element, elements: Element[]) {
  if (isNumberBlock(element) || isTable(element)) return true;
  const body = element.type === 'rectangle' ? elements.find(text => text.type === 'text' && text.containerId === element.id)
    : element.type === 'text' && !isCellText(element) && formulaOwner(element, elements) === element ? element : undefined;
  return !!body && !body.formulaText && numericValue(body.text.trim()) !== null;
}

/** A page, or an item on another page, offered while typing a reference. */
export interface PageSuggestion { id: string; label: string; insert: string; target: { targetId: string; pageId: string } | null }
export type FormulaSuggestion = Element | PageSuggestion;

export function formulaSuggestions(s: State): FormulaSuggestion[] {
  const editing = s.editing, draft = editing?.formula;
  if (!editing || !draft || draft.picked) return [];
  const range = referenceRange(editing.element.text, draft.start, draft.end, draft.inline && draft.inline.start + 2, draft.inline && draft.inline.end - 1);
  if (!range) return [];
  const query = range.query.toLowerCase();
  const others = s.pages.filter(page => page.id !== s.activePageId);
  const qualified = /^(?:'(?:[^']|'')*'|[a-z_][a-z0-9_]*)!/i.exec(query)?.[0];
  if (qualified) {
    const page = others.find(page => [page.name, quoteSheet(page.name)].some(name => name.toLowerCase() + '!' === qualified));
    const rest = query.slice(qualified.length);
    return (page?.elements ?? []).filter(element => (isNumberBlock(element) || isTable(element)) && referenceName(element).toLowerCase().startsWith(rest))
      .slice(0, 8).map(element => {
        const label = quoteSheet(page!.name) + '!' + referenceName(element);
        return isTable(element) ? { id: element.id, label, insert: label + '.', target: null }
          : { id: element.id, label, insert: label, target: { targetId: element.id, pageId: page!.id } };
      });
  }
  const local = s.elements.filter(element => (isNumberBlock(element) || isTable(element) && element.id !== editing.container?.id)
    && referenceName(element).toLowerCase().startsWith(query));
  const pages = others.filter(page => [page.name, quoteSheet(page.name)].some(name => name.toLowerCase().startsWith(query)))
    .map(page => ({ id: page.id, label: quoteSheet(page.name) + '!', insert: quoteSheet(page.name) + '!', target: null }));
  return [...local, ...pages].slice(0, 8);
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
    const layerName = s.layers[elementKey(owner.id)]?.name || owner.name;
    return assignFormulaName(layerName || label, names, layerName && validFormulaName(layerName) ? layerName : undefined);
  }

  private setName(owner: Element, name: string) {
    const body = owner.type === 'text' ? owner : this.bodyOf(owner);
    const value = body?.formulaText ? '' : body?.text.trim() ?? '';
    owner.numberBlock = { input: numericValue(value) === null ? '' : value, references: [], ...owner.numberBlock, name, inline: true };
    clearLayerName(this.app.state.layers, owner.id);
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
    a.respellPages();
    s.projectId ??= uid();
    a.commit();
    return '';
  }

  applyInput(text: Element, container: Element | undefined, references: FormulaReference[] | undefined, pickedNames?: Map<string, PickedFormulaName>, format?: NumberBlockData['format']) {
    const s = this.app.state, owner = container?.type === 'rectangle' ? container : text;
    const previous = owner.numberBlock;
    const namedNumber = (s.layers[elementKey(owner.id)]?.name || owner.name) && !text.formulaText && numericValue(text.text.trim()) !== null;
    if (!references && !previous && !text.formulaText && !namedNumber) return;
    const ownName = this.savePickedNames(references ?? text.formulaText?.references, pickedNames, owner.id);
    const isSingleFormula = text.formulaText && singleFormulaRange(text.formulaText.source.text);
    if (!references && !previous && !ownName && !isSingleFormula && !namedNumber) {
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
    const bindings = bindFormula(data.input, [...s.elements.filter(element => element.id !== owner.id), { ...owner, numberBlock: data }], references, undefined, workbook(s));
    owner.numberBlock = { ...data, references: bindings };
    clearLayerName(s.layers, owner.id);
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
    return bindFormula(input, this.app.state.elements, references, tableId, workbook(this.app.state));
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

  /** Writes current results into a page's formula text. Returns whether any text changed. */
  refresh(elements = this.app.state.elements, pageId = this.app.state.activePageId) {
    const a = this.app;
    let changed = false;
    const blocks = elements.filter(isNumberBlock);
    const formulaTexts = elements.filter(element => element.type === 'text' && element.formulaText);
    const cells = elements.filter(element => element.cell);
    if (!blocks.length && !formulaTexts.length && !cells.length) return false;
    const bodies = new Map(elements.flatMap(element => element.type === 'text' && element.containerId ? [[element.containerId, element] as const] : []));
    for (const block of blocks) if (block.type === 'rectangle' && block.numberBlock.input && !bodies.has(block.id)) {
      block.numberBlock.input = ''; block.numberBlock.references = [];
    }
    const results = pageFormulaResults(elements, usesOtherPages(elements, pageId) ? workbook(a.state, pageId) : undefined);
    for (const block of blocks) {
      const data = block.numberBlock, text = block.type === 'text' ? block : bodies.get(block.id);
      if (!text || text.formulaText || !data.input || !data.input.startsWith('=') && !data.format) continue;
      if (!replaceDisplayedText(text, displayNumber(block, results.get(block.id)))) continue;
      changed = true;
      if (!text.containerId) a.measure(text);
    }
    for (const text of cells) {
      const result = results.get(text.id);
      if (!result || !replaceDisplayedText(text, formatFormulaResult(result, text.cell!.format))) continue;
      changed = true;
      a.measure(text);
    }
    for (const text of formulaTexts) {
      const ownResult = results.get(text.containerId ?? text.id) ?? results.get(text.id);
      const rendered = renderFormulaText(text.formulaText!, results, ownResult);
      if (text.text === rendered.text && JSON.stringify(text.textSpans) === JSON.stringify(rendered.textSpans)) continue;
      Object.assign(text, rendered);
      changed = true;
      if (!text.containerId) a.measure(text);
    }
    return changed;
  }

  pick(source: FormulaSuggestion) {
    const a = this.app, s = a.state, editing = s.editing, draft = editing?.formula;
    if (!draft) return;
    if ('insert' in source) { this.insertReference(source.insert, source.target); return; }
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

  private insertReference(name: string, target: { targetId: string; endId?: string; pageId?: string } | null, from?: number) {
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
