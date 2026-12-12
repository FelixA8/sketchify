import {
  assignFormulaName, bindFormula, displayNumber, editFormula, formulaOwner, isNumberBlock,
  numericValue, pageFormulaResults, replaceFormulaText, validFormulaName, type FormulaReference, type NumberBlockData,
} from '../formulas';
import { renderFormulaText, singleFormulaRange } from '../formula-text';
import { textContainer } from '../bound-text';
import { createElement, uid } from '../scene';
import { rangeMarks } from '../text';
import type { Element } from '../types';
import type { Controller } from './controller';
import type { PickedFormulaName, State } from './store';
import { snapshot } from './store';

export function referenceRange(input: string, start: number, end = start, first = 1, last = input.length) {
  start = Math.min(last, Math.max(first, start));
  end = Math.min(last, Math.max(start, end));
  if (start !== end) return { start, end, query: input.slice(start, end) };
  const before = input.slice(first, start).match(/[a-z][a-z0-9_]*$/i)?.[0] ?? '';
  const after = input.slice(start, last).match(/^[a-z0-9_]*/i)?.[0] ?? '';
  return { start: start - before.length, end: end + after.length, query: before };
}

export function formulaSuggestions(s: State) {
  const editing = s.editing, draft = editing?.formula;
  if (!editing || !draft || draft.picked) return [];
  const { query } = referenceRange(editing.element.text, draft.start, draft.end, draft.inline && draft.inline.start + 2, draft.inline && draft.inline.end - 1);
  return s.elements.filter(isNumberBlock).filter(block => block.numberBlock.name.toLowerCase().startsWith(query.toLowerCase())).slice(0, 8);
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
    const names = new Set(s.elements.filter(isNumberBlock).filter(block => block.id !== owner.id).map(block => block.numberBlock.name.toLowerCase()));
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
    if (s.elements.some(block => block.id !== owner.id && isNumberBlock(block) && block.numberBlock.name.toLowerCase() === name.toLowerCase())) {
      return 'That formula name is already in use on this page.';
    }
    if (owner.numberBlock?.name === name) return '';
    this.setName(owner, name);
    const blocks = s.elements.filter(isNumberBlock);
    for (const block of blocks) {
      const data = block.numberBlock;
      if (data.references.some(ref => ref.targetId === owner.id)) Object.assign(data, editFormula(data.input, data.references, blocks));
    }
    s.projectId ??= uid();
    a.commit();
    return '';
  }

  applyInput(text: Element, container: Element | undefined, references: FormulaReference[] | undefined, pickedNames?: Map<string, PickedFormulaName>, format?: NumberBlockData['format']) {
    const s = this.app.state, owner = container?.type === 'rectangle' ? container : text;
    const previous = owner.numberBlock;
    if (!references && !previous && !text.formulaText) return;
    const selectedTargets = new Set((references ?? text.formulaText?.references)?.map(ref => ref.targetId));
    let ownName: string | undefined;
    for (const [sourceId, choice] of pickedNames ?? []) {
      if (!selectedTargets.has(choice.targetId)) continue;
      if (choice.targetId === owner.id) ownName = choice.name;
      else this.savePickedName(sourceId, choice);
    }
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
    if (!blocks.length && !formulaTexts.length) return;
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
    const field = a.text.editor, selection = field.captureSelection();
    const { start, end } = referenceRange(field.model.text, selection.start, selection.end, draft.inline && draft.inline.start + 2, draft.inline && draft.inline.end - 1);
    const { name, targetId } = choice;
    const references = replaceFormulaText(snapshot(editing.formulaData.references), start, end, name.length);
    a.get('text-editor').focus({ preventScroll: true });
    field.select(start, end);
    field.insert(name);
    const next = s.editing?.formula;
    if (!next) return;
    editing.formulaData.references = [...references, { start, end: start + name.length, targetId }].sort((left, right) => left.start - right.start);
    next.active = -1; next.picked = true; a.text.rememberFormula();
    s.numberHint = source.id;
  }

  sourceAt(element: Element) {
    const elements = this.app.state.elements, owner = formulaOwner(element, elements);
    if (owner.type === 'text' || owner.type === 'rectangle') return owner;
    if (textContainer(owner)) return this.bodyOf(owner) ?? owner;
  }
}
