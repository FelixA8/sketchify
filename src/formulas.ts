import type { Element } from './types';
import { singleFormulaInput, type FormulaTextData } from './formula-text';

export interface FormulaReference { start: number; end: number; targetId: string | null }
export const RESULT_CURRENCIES = ['USD', 'EUR', 'GBP', 'IDR'] as const;
export type ResultStyle = 'number' | 'percent' | typeof RESULT_CURRENCIES[number];
export interface ResultFormat { style: ResultStyle; decimals?: number }
export interface NumberBlockData {
  name: string;
  input: string;
  references: FormulaReference[];
  inline?: true;
  format?: 'usd' | ResultFormat;
}
export type NumberBlock = Element & { type: 'rectangle' | 'text'; numberBlock: NumberBlockData };
export const isNumberBlock = (element: Element): element is NumberBlock => (element.type === 'rectangle' || element.type === 'text') && !!element.numberBlock;

export const FORMULA_LIMIT = 4096;
export const FORMULA_NAME_INSET = 6;
export const FORMULA_NAME_SIZE = 16;
export const FORMULA_NAME_GAP = 5;
export const NAME_LIMIT = 64;
const namePattern = /^[a-z][a-z0-9_]*$/i;
export const validFormulaName = (name: string) => name.length <= NAME_LIMIT && namePattern.test(name);
const identifier = /[a-z][a-z0-9_]*/iy;
const decimal = /(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?/iy;
const literal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?$/i;

function availableNumberedName(base: string, names: Set<string>, start = 2n): string {
  for (let index = start; ; index++) {
    const suffix = '_' + index;
    if (suffix.length >= NAME_LIMIT) return availableNumberedName(base, names);
    const name = base.slice(0, NAME_LIMIT - suffix.length) + suffix;
    if (!names.has(name.toLowerCase())) return name;
  }
}

export function nextFormulaName(name: string, names: Set<string>) {
  const suffix = /_([1-9]\d*)$/.exec(name);
  return suffix
    ? availableNumberedName(name.slice(0, suffix.index), names, BigInt(suffix[1]) + 1n)
    : availableNumberedName(name, names);
}

export function assignFormulaName(label: string, names: Set<string>, preferred = '') {
  const base = preferred || label.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '').slice(0, NAME_LIMIT);
  if (base) return names.has(base.toLowerCase()) ? availableNumberedName(base, names) : base;
  let index = 1;
  while (names.has('a' + index)) index++;
  return 'A' + index;
}

export function formulaOwner(text: Element, elements: Element[]) {
  return (text.containerId && elements.find(element => element.id === text.containerId && element.type === 'rectangle')) || text;
}

interface Token { text: string; start: number; kind: 'number' | 'name' | 'symbol' }
function tokens(input: string): Token[] {
  const result: Token[] = [];
  for (let start = 1; start < input.length;) {
    if (/\s/.test(input[start])) { start++; continue; }
    decimal.lastIndex = identifier.lastIndex = start;
    const number = decimal.exec(input), name = number ? null : identifier.exec(input);
    const text = number?.[0] ?? name?.[0] ?? input[start];
    result.push({ text, start, kind: number ? 'number' : name ? 'name' : 'symbol' });
    start += text.length;
  }
  return result;
}

function referenceTokens(input: string) {
  if (!input.startsWith('=')) return [];
  const all = tokens(input);
  return all.flatMap((token, index) => token.kind === 'name' && all[index + 1]?.text !== '(' ? [token] : []);
}

export function bindFormula(input: string, elements: Element[], previous: FormulaReference[] = []): FormulaReference[] {
  const byName = new Map(elements.filter(isNumberBlock).map(block => [block.numberBlock.name.toLowerCase(), block.id]));
  const byStart = new Map(previous.map(ref => [ref.start, ref]));
  return referenceTokens(input).map(token => {
    const end = token.start + token.text.length, known = byStart.get(token.start);
    return { start: token.start, end, targetId: known?.end === end ? known.targetId : byName.get(token.text.toLowerCase()) ?? null };
  });
}

export function editFormula(input: string, references: FormulaReference[], elements: Element[]) {
  const names = new Map(elements.filter(isNumberBlock).map(block => [block.id, block.numberBlock.name]));
  let text = '', offset = 0;
  const updated = references.map(ref => {
    text += input.slice(offset, ref.start);
    const start = text.length;
    text += (ref.targetId && names.get(ref.targetId)) || input.slice(ref.start, ref.end);
    offset = ref.end;
    return { ...ref, start, end: text.length };
  });
  return { input: text + input.slice(offset), references: updated };
}

export function replaceFormulaText<T extends { start: number; end: number }>(references: T[], start: number, end: number, inserted: number): T[] {
  const delta = inserted - (end - start);
  return references.flatMap(ref => ref.end <= start ? [ref] : ref.start >= end
    ? [{ ...ref, start: ref.start + delta, end: ref.end + delta }] : []);
}

export function readResultFormat(value: unknown): ResultFormat | undefined {
  if (!value || typeof value !== 'object') return;
  const { style, decimals } = value as Partial<ResultFormat>;
  if (!style || style !== 'number' && style !== 'percent' && !RESULT_CURRENCIES.some(currency => currency === style)) return;
  return { style, ...(typeof decimals === 'number' && Number.isInteger(decimals) && decimals >= 0 && decimals <= 6 ? { decimals } : {}) };
}

export function readFormulaReferences(value: unknown): FormulaReference[] {
  const ranges = new Map<number, FormulaReference>();
  if (Array.isArray(value)) for (const ref of value) {
    if (ref && Number.isInteger(ref.start) && Number.isInteger(ref.end) && (ref.targetId === null || typeof ref.targetId === 'string' && ref.targetId.length <= 256)) ranges.set(ref.start, ref);
  }
  return [...ranges.values()];
}

export function changedFormulaText(before: string, after: string, hint?: { start: number; end: number }) {
  if (hint) {
    const inserted = after.length - before.length + hint.end - hint.start;
    if (inserted >= 0 && before.slice(0, hint.start) === after.slice(0, hint.start)
      && before.slice(hint.end) === after.slice(hint.start + inserted)) return { ...hint, inserted };
  }
  let start = 0, end = before.length, nextEnd = after.length;
  while (start < end && start < nextEnd && before[start] === after[start]) start++;
  while (end > start && nextEnd > start && before[end - 1] === after[nextEnd - 1]) { end--; nextEnd--; }
  return { start, end, inserted: nextEnd - start };
}

export function readNumberBlock(value: unknown): NumberBlockData {
  const raw = value && typeof value === 'object' ? value as Partial<NumberBlockData> : {};
  const input = typeof raw.input === 'string' ? raw.input.trim() : '';
  const format = raw.format === 'usd' ? 'usd' : readResultFormat(raw.format);
  return {
    name: typeof raw.name === 'string' && validFormulaName(raw.name) ? raw.name : '',
    input,
    references: bindFormula(input, [], readFormulaReferences(raw.references)),
    ...(raw.inline === true ? { inline: true } : {}),
    ...(format ? { format } : {}),
  };
}

export type FormulaError = 'syntax' | 'missing' | 'empty' | 'division' | 'cycle' | 'dependency' | 'range';
export type FormulaResult = { value: number } | { error: FormulaError; reference?: string };
export const formulaErrors: Record<FormulaError, string> = {
  syntax: 'Invalid formula', missing: 'Missing reference', empty: 'Input has no value', division: 'Division by zero',
  cycle: 'Circular reference', dependency: 'Input has an error', range: 'Number out of range',
};
export function formulaErrorMessage(result: Extract<FormulaResult, { error: FormulaError }>) {
  const description = result.reference ? formulaErrors[result.error] + ' (' + result.reference + ')' : formulaErrors[result.error];
  const action: Record<FormulaError, string> = {
    syntax: 'Check the operators, parentheses, and function arguments.',
    missing: 'Replace the reference with a named item on this page.',
    empty: 'Enter a number or formula in the referenced item.',
    division: 'Use a nonzero divisor.',
    cycle: 'Remove one of the references in the loop.',
    dependency: 'Fix the referenced block first.',
    range: 'Use smaller numbers.',
  };
  return description + '. ' + action[result.error];
}

export function numericValue(input: string) {
  if (!literal.test(input)) return null;
  const value = input.endsWith('%') ? Number(input.slice(0, -1)) / 100 : Number(input);
  return Number.isFinite(value) ? value : null;
}

type Expression =
  | { kind: 'number'; value: number }
  | { kind: 'reference'; targetId: string | null; name: string }
  | { kind: 'unary'; operator: string; operand: Expression }
  | { kind: 'binary'; operator: string; left: Expression; right: Expression }
  | { kind: 'call'; name: 'SUM' | 'MIN' | 'MAX'; args: Expression[] };

class FormulaParser {
  private position = 0;
  private depth = 0;
  private bindings: Map<number, string | null>;
  constructor(private items: Token[], refs: FormulaReference[]) {
    this.bindings = new Map(refs.map(ref => [ref.start, ref.targetId]));
  }
  parse() {
    if (this.items.length > 512) throw new Error('Formula has too many tokens.');
    const expression = this.expression(0);
    if (this.position !== this.items.length) throw new Error('Unexpected token.');
    return expression;
  }
  private take(text: string) {
    if (this.items[this.position]?.text !== text) return false;
    this.position++;
    return true;
  }
  private expression(precedence: number): Expression {
    if (++this.depth > 96) throw new Error('Formula is too deeply nested.');
    let left = this.operand();
    while (this.position < this.items.length) {
      const operator = this.items[this.position].text;
      const next = operator === '+' || operator === '-' ? 1 : operator === '*' || operator === '/' ? 2 : 0;
      if (next <= precedence) break;
      this.position++;
      left = { kind: 'binary', operator, left, right: this.expression(next) };
    }
    this.depth--;
    return left;
  }
  private operand(): Expression {
    const item = this.items[this.position++];
    if (!item) throw new Error('Expected a value.');
    if (item.kind === 'number') return { kind: 'number', value: numericValue(item.text) ?? Infinity };
    if (item.text === '+' || item.text === '-') return { kind: 'unary', operator: item.text, operand: this.expression(2) };
    if (item.text === '(') {
      const expression = this.expression(0);
      if (!this.take(')')) throw new Error('Expected a closing parenthesis.');
      return expression;
    }
    if (item.kind === 'name') {
      if (!this.take('(')) return { kind: 'reference', name: item.text, targetId: this.bindings.get(item.start) ?? null };
      const name = item.text.toUpperCase();
      if (name !== 'SUM' && name !== 'MIN' && name !== 'MAX') throw new Error('Unknown function.');
      const args = [this.expression(0)];
      while (this.take(',')) args.push(this.expression(0));
      if (!this.take(')')) throw new Error('Expected a closing parenthesis.');
      return { kind: 'call', name, args };
    }
    throw new Error('Expected a value.');
  }
}

const finiteResult = (value: number): FormulaResult => Number.isFinite(value) ? { value } : { error: 'range' };
function evaluate(expression: Expression, results: ReadonlyMap<string, FormulaResult>): FormulaResult {
  switch (expression.kind) {
    case 'number': return finiteResult(expression.value);
    case 'reference': {
      const result = expression.targetId ? results.get(expression.targetId) : undefined;
      if (!result) return { error: 'missing', reference: expression.name };
      return 'error' in result ? { error: result.error === 'empty' ? 'empty' : 'dependency', reference: expression.name } : result;
    }
    case 'unary': {
      const value = evaluate(expression.operand, results);
      return 'error' in value ? value : finiteResult(expression.operator === '-' ? -value.value : value.value);
    }
    case 'binary': {
      const left = evaluate(expression.left, results), right = evaluate(expression.right, results);
      if ('error' in left) return left;
      if ('error' in right) return right;
      if (expression.operator === '/' && right.value === 0) return { error: 'division' };
      const a = left.value, b = right.value;
      return finiteResult(expression.operator === '+' ? a + b : expression.operator === '-' ? a - b : expression.operator === '*' ? a * b : a / b);
    }
    case 'call': {
      const values: number[] = [];
      for (const argument of expression.args) {
        const result = evaluate(argument, results);
        if ('error' in result) return result;
        values.push(result.value);
      }
      return finiteResult(expression.name === 'SUM' ? values.reduce((sum, value) => sum + value, 0)
        : expression.name === 'MIN' ? Math.min(...values) : Math.max(...values));
    }
  }
}

function evaluationOrder(edges: Map<string, string[]>) {
  const seen = new Set<string>(), order: string[] = [];
  for (const id of edges.keys()) {
    if (seen.has(id)) continue;
    seen.add(id);
    const stack = [{ id, next: edges.get(id)!.values() }];
    while (stack.length) {
      const top = stack.at(-1)!, edge = top.next.next();
      if (edge.done) { order.push(top.id); stack.pop(); }
      else if (!seen.has(edge.value)) {
        seen.add(edge.value);
        stack.push({ id: edge.value, next: edges.get(edge.value)!.values() });
      }
    }
  }
  return order;
}

function cycleMembers(edges: Map<string, string[]>, order: string[]) {
  const reverse = new Map([...edges.keys()].map(id => [id, [] as string[]]));
  for (const [id, inputs] of edges) for (const input of inputs) reverse.get(input)!.push(id);
  const seen = new Set<string>(), cycles = new Set<string>();
  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i];
    if (seen.has(id)) continue;
    seen.add(id);
    const members = [id];
    for (let j = 0; j < members.length; j++) for (const next of reverse.get(members[j])!) {
      if (!seen.has(next)) { members.push(next); seen.add(next); }
    }
    if (members.length > 1 || edges.get(id)!.includes(id)) for (const member of members) cycles.add(member);
  }
  return cycles;
}

const formulaCache = new WeakMap<Element[], ReadonlyMap<string, FormulaResult>>();
let lastBlocks: Map<string, NumberBlockData | FormulaTextData> | undefined;
let lastResults: ReadonlyMap<string, FormulaResult> | undefined;

export function pageFormulaResults(elements: Element[]): ReadonlyMap<string, FormulaResult> {
  const cacheable = Object.isFrozen(elements);
  const cached = cacheable && formulaCache.get(elements);
  if (cached) return cached;
  const blocks = new Map<string, NumberBlockData | FormulaTextData>();
  const rectangles = new Set<string>();
  for (const element of elements) if (isNumberBlock(element)) {
    blocks.set(element.id, element.numberBlock);
    if (element.type === 'rectangle') rectangles.add(element.id);
  }
  for (const element of elements) if (element.type === 'text' && element.formulaText) {
    const ownerId = element.containerId && rectangles.has(element.containerId) ? element.containerId : element.id;
    if (blocks.has(ownerId)) blocks.set(ownerId, element.formulaText);
  }
  if (cacheable && lastBlocks && lastResults && lastBlocks.size === blocks.size && [...blocks].every(([id, data]) => lastBlocks!.get(id) === data)) {
    formulaCache.set(elements, lastResults);
    return lastResults;
  }
  const expressions = new Map<string, Expression>(), results = new Map<string, FormulaResult>(), edges = new Map<string, string[]>();
  for (const [id, source] of blocks) {
    const data = 'source' in source ? singleFormulaInput(source) : source;
    edges.set(id, []);
    if (!data?.input.startsWith('=')) {
      const value = data ? numericValue(data.input) : null;
      results.set(id, value === null ? { error: data?.input ? 'syntax' : 'empty' } : { value });
      continue;
    }
    try {
      expressions.set(id, new FormulaParser(tokens(data.input), data.references).parse());
      edges.set(id, data.references.flatMap(ref => ref.targetId && blocks.has(ref.targetId) ? [ref.targetId] : []));
    } catch { results.set(id, { error: 'syntax' }); }
  }
  const order = evaluationOrder(edges);
  for (const id of cycleMembers(edges, order)) results.set(id, { error: 'cycle' });
  for (const id of order) if (!results.has(id)) results.set(id, evaluate(expressions.get(id)!, results));
  if (cacheable) {
    lastBlocks = blocks; lastResults = results; formulaCache.set(elements, results);
  }
  return results;
}

const numberFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });
const usdFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const resultFormats = new Map<string, Intl.NumberFormat>();

export function evaluateFormula(input: string, references: FormulaReference[], results: ReadonlyMap<string, FormulaResult>): FormulaResult {
  try {
    return evaluate(new FormulaParser(tokens(input), references).parse(), results);
  } catch { return { error: 'syntax' }; }
}

export function formatFormulaResult(result: FormulaResult, format?: NumberBlockData['format']) {
  if ('error' in result) return formulaErrors[result.error];
  if (format === 'usd') return usdFormat.format(result.value);
  if (format && (format.style !== 'number' || format.decimals !== undefined)) {
    const { style, decimals } = format;
    const key = style + ':' + decimals;
    let formatter = resultFormats.get(key);
    if (!formatter) {
      const options: Intl.NumberFormatOptions = style === 'number' ? { style: 'decimal' } : style === 'percent'
        ? { style } : { style: 'currency', currency: style };
      Object.assign(options, decimals === undefined ? { maximumFractionDigits: style === 'percent' ? 6 : undefined }
        : { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
      formatter = new Intl.NumberFormat('en-US', options);
      resultFormats.set(key, formatter);
    }
    return formatter.format(result.value);
  }
  if (result.value !== 0 && (Math.abs(result.value) < .000001 || Math.abs(result.value) >= 1e12)) return result.value.toExponential(5);
  return numberFormat.format(result.value);
}

export function displayNumber(block: NumberBlock, result: FormulaResult | undefined) {
  if (!result) return '—';
  const { format, input } = block.numberBlock;
  if (!('error' in result) && !format && !input.startsWith('=') && input.endsWith('%')) return input;
  return formatFormulaResult(result, format);
}
