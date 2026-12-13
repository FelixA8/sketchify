import {
  bindFormula, editFormula, evaluateFormula, formatFormulaResult, isNumberBlock, readFormulaReferences, readResultFormat,
  replaceFormulaText, type FormulaReference, type FormulaResult, type ResultFormat, type Workbook,
} from './formulas';
import { normalizeTextSpans } from './scene';
import { rangeMarks, replaceRange } from './text';
import type { Element, TextModel } from './types';

interface TextRange { start: number; end: number }
export interface InlineResultFormat extends TextRange { format: ResultFormat }
export interface FormulaTextData {
  source: TextModel;
  references: FormulaReference[];
  formats: InlineResultFormat[];
}

export function inlineFormulas(text: string): TextRange[] {
  return [...text.matchAll(/\[=(?:"(?:[^"\r\n]|"")*"(?!")|'(?:[^'\r\n]|'')*'!|[^"[\]\r\n])*\]/g)]
    .map(match => ({ start: match.index, end: match.index + match[0].length }));
}

export function singleFormulaRange(text: string): TextRange | undefined {
  const [range] = inlineFormulas(text);
  if (range && range.start === text.length - text.trimStart().length && range.end === text.trimEnd().length) return range;
}

function referencesWithin(references: FormulaReference[], start: number, end: number) {
  return references.filter(ref => ref.start >= start && ref.end <= end)
    .map(ref => ({ ...ref, start: ref.start - start, end: ref.end - start }));
}

function formulaTextInput(data: FormulaTextData, { start, end }: TextRange) {
  return { input: data.source.text.slice(start + 1, end - 1), references: referencesWithin(data.references, start + 1, end - 1) };
}

export function singleFormulaInput(data: FormulaTextData | undefined) {
  const range = data && singleFormulaRange(data.source.text);
  if (!data || !range) return;
  return { ...formulaTextInput(data, range), format: data.formats.find(entry => entry.start === range.start)?.format };
}

export function bindFormulaText(source: TextModel, elements: Element[], references: FormulaReference[], formats: InlineResultFormat[], book?: Workbook): FormulaTextData | undefined {
  const ranges = inlineFormulas(source.text);
  if (!ranges.length) return;
  const openings = new Set(ranges.map(range => range.start));
  return {
    source,
    references: ranges.flatMap(({ start, end }) => {
      const offset = start + 1;
      return bindFormula(source.text.slice(offset, end - 1), elements, referencesWithin(references, offset, end - 1), undefined, book)
        .map(ref => ({ ...ref, start: ref.start + offset, end: ref.end + offset }));
    }),
    formats: formats.filter(format => openings.has(format.start) && format.end === format.start + 2),
  };
}

export function readFormulaText(value: unknown) {
  if (!value || typeof value !== 'object') return;
  const { source, references, formats } = value as Partial<FormulaTextData>;
  if (typeof source?.text !== 'string') return;
  const known = Array.isArray(formats) ? formats.flatMap(entry => {
    const format = readResultFormat(entry?.format);
    return format && Number.isInteger(entry.start) && Number.isInteger(entry.end) ? [{ start: entry.start, end: entry.end, format }] : [];
  }) : [];
  return bindFormulaText({ text: source.text, textSpans: normalizeTextSpans(source.text, source.textSpans) }, [], readFormulaReferences(references), known);
}

export function editFormulaText(data: FormulaTextData, elements: Element[], book?: Workbook): FormulaTextData {
  const { input, references } = editFormula(data.source.text, data.references, elements, undefined, book);
  if (input === data.source.text) return data;
  let { source, formats } = data;
  for (let index = references.length - 1; index >= 0; index--) {
    const { start, end } = data.references[index], next = references[index];
    const name = input.slice(next.start, next.end);
    if (source.text.slice(start, end) === name) continue;
    source = replaceRange(source, start, end, name, rangeMarks(source.text, source.textSpans, start, end));
    formats = replaceFormulaText(formats, start, end, name.length);
  }
  return { source, references, formats };
}

/** Respells every stored reference after a rename or a change to a table's rows and columns. */
export function rewriteReferences(elements: Element[], book?: Workbook) {
  for (const element of elements) {
    if (isNumberBlock(element)) Object.assign(element.numberBlock, editFormula(element.numberBlock.input, element.numberBlock.references, elements, undefined, book));
    if (element.cell) Object.assign(element.cell, editFormula(element.cell.input, element.cell.references, elements, element.containerId!, book));
    if (element.formulaText) element.formulaText = editFormulaText(element.formulaText, elements, book);
  }
}

export function renderFormulaText(data: FormulaTextData, results: ReadonlyMap<string, FormulaResult>, scalarResult?: FormulaResult): TextModel {
  const { source } = data;
  const formats = new Map(data.formats.map(entry => [entry.start, entry.format]));
  let rendered = source;
  const single = scalarResult && singleFormulaRange(source.text);
  for (const range of inlineFormulas(source.text).reverse()) {
    const { start, end } = range;
    const { input, references } = formulaTextInput(data, range);
    const result = single && scalarResult ? scalarResult : evaluateFormula(input, references, results);
    const value = formatFormulaResult(result, formats.get(start));
    rendered = replaceRange(rendered, start, end, value, rangeMarks(source.text, source.textSpans, start, end));
  }
  return rendered;
}
