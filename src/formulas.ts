import type { Element } from './types';
import { singleFormulaInput, type FormulaTextData } from './formula-text';
import { compare, comparisonPattern, finiteResult, numericFunctions, wildcardMatcher, type Comparison } from './formula-functions';
import { cellAddress, cellId, columnIndex, columnName, covered, indexOfKey, isCellText, isTable, keyAt, parseCellId, type CellIndex, type Table } from './table';

// Table references target a cell id; ranges also carry the id of the opposite corner.
export interface FormulaReference { start: number; end: number; targetId: string | null; endId?: string }
export interface CellFormula { input: string; references: FormulaReference[]; format?: ResultFormat }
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
/** Every name a formula can use on a page: number blocks and tables share one namespace. */
export function formulaNames(elements: Element[], exclude?: string) {
  return new Set(elements.flatMap(element => element.id === exclude ? []
    : isNumberBlock(element) ? [element.numberBlock.name.toLowerCase()]
    : isTable(element) ? [element.table.name.toLowerCase()] : []));
}
const identifier = /[a-z][a-z0-9_]*/iy;
const functionIdentifier = /[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*(?=\s*\()/iy;
const cell = '[a-z]{1,3}[1-9]\\d{0,3}';
const address = new RegExp(`(?:#REF|(?:[a-z][a-z0-9_]*\\.)?(?:${cell}(?::${cell})?|[a-z]{1,3}:[a-z]{1,3}))(?![a-z0-9_]|\\s*\\()`, 'iy');
const decimal = /(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?/iy;
const literal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?$/i;
const quoted = /"(?:[^"\r\n]|"")*"(?!")/y;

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

export function assignTableName(names: Set<string>, preferred = '') {
  if (preferred && !names.has(preferred.toLowerCase())) return preferred;
  if (preferred) return assignFormulaName('', names, preferred);
  let index = 1;
  while (names.has('table_' + index)) index++;
  return 'table_' + index;
}

export function formulaOwner(text: Element, elements: Element[]) {
  return (text.containerId && elements.find(element => element.id === text.containerId && element.type === 'rectangle')) || text;
}

interface Token { text: string; start: number; kind: 'number' | 'name' | 'string' | 'symbol' }
function tokens(input: string): Token[] {
  const result: Token[] = [];
  for (let start = 1; start < input.length;) {
    if (/\s/.test(input[start])) { start++; continue; }
    if (input[start] === '"') {
      quoted.lastIndex = start;
      const string = quoted.exec(input);
      if (!string) { result.push({ text: input.slice(start), start, kind: 'symbol' }); break; }
      result.push({ text: string[0], start, kind: 'string' });
      start += string[0].length;
      continue;
    }
    decimal.lastIndex = identifier.lastIndex = address.lastIndex = functionIdentifier.lastIndex = start;
    const number = decimal.exec(input), name = number ? null : functionIdentifier.exec(input) ?? address.exec(input) ?? identifier.exec(input);
    const pair = input.slice(start, start + 2);
    const symbol = pair === '<>' || pair === '<=' || pair === '>=' ? pair : input[start];
    const text = number?.[0] ?? name?.[0] ?? symbol;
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

const tablesOf = (elements: Element[]) => elements.filter(isTable);
const corner = (table: Table, { row, column }: CellIndex) => cellId(table.id, keyAt(table.table, row, column));
const columnId = (table: Table, column: number) => cellId(table.id, `*.${table.table.columns[column].id}`);

/** Resolves `B2`, `B2:B5`, `B:B` and their `table.` forms. Returns undefined when the text is not a cell of a known table. */
function bindCells(text: string, tables: Table[], owner?: string): { targetId: string; endId?: string } | undefined {
  const dot = text.indexOf('.');
  const table = dot < 0 ? tables.find(table => table.id === owner)
    : tables.find(table => table.table.name.toLowerCase() === text.slice(0, dot).toLowerCase());
  if (!table) return;
  const parts = text.slice(dot + 1).split(':').map(part => /^([a-z]{1,3})(\d*)$/i.exec(part));
  if (parts.some(part => !part)) return;
  const { rows, columns } = table.table;
  const indexes = parts.map(part => ({ column: columnIndex(part![1]), row: part![2] ? Number(part![2]) - 1 : -1 }));
  if (indexes.some(index => index.column >= columns.length || index.row >= rows.length)) return;
  if (indexes.every(index => index.row >= 0)) {
    return { targetId: corner(table, indexes[0]), ...(indexes[1] ? { endId: corner(table, indexes[1]) } : {}) };
  }
  if (indexes.length < 2 || indexes.some(index => index.row >= 0)) return;
  return { targetId: columnId(table, indexes[0].column), endId: columnId(table, indexes[1].column) };
}

export function bindFormula(input: string, elements: Element[], previous: FormulaReference[] = [], owner?: string): FormulaReference[] {
  const byName = new Map(elements.filter(isNumberBlock).map(block => [block.numberBlock.name.toLowerCase(), block.id]));
  const byStart = new Map(previous.map(ref => [ref.start, ref]));
  const tables = tablesOf(elements);
  return referenceTokens(input).map(token => {
    const end = token.start + token.text.length, known = byStart.get(token.start);
    if (known?.end === end) return { start: token.start, end, targetId: known.targetId, ...(known.endId ? { endId: known.endId } : {}) };
    return { start: token.start, end, ...(bindCells(token.text, tables, owner) ?? { targetId: byName.get(token.text.toLowerCase()) ?? null }) };
  });
}

/** The current spelling of a table reference, `#REF` once its target is gone. */
function cellReferenceText(ref: FormulaReference, tables: Map<string, Table>, owner?: string) {
  const ids = [ref.targetId, ref.endId].flatMap(id => id ? [parseCellId(id)] : []);
  const table = ids[0] && tables.get(ids[0].tableId);
  if (!table) return '#REF';
  const parts = ids.map(id => {
    if (id?.rowId === '*') {
      const column = table.table.columns.findIndex(track => track.id === id.columnId);
      return column < 0 ? undefined : columnName(column);
    }
    const index = id && indexOfKey(table.table, id.key);
    return index && cellAddress(index);
  });
  if (parts.some(part => !part)) return '#REF';
  return (table.id === owner ? '' : table.table.name + '.') + parts.join(':');
}

export function editFormula(input: string, references: FormulaReference[], elements: Element[], owner?: string) {
  const names = new Map(elements.filter(isNumberBlock).map(block => [block.id, block.numberBlock.name]));
  const tables = new Map(tablesOf(elements).map(table => [table.id, table]));
  let text = '', offset = 0;
  const updated = references.map(ref => {
    text += input.slice(offset, ref.start);
    const start = text.length;
    text += ref.targetId && parseCellId(ref.targetId) ? cellReferenceText(ref, tables, owner)
      : (ref.targetId && names.get(ref.targetId)) || input.slice(ref.start, ref.end);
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
    if (ref && Number.isInteger(ref.start) && Number.isInteger(ref.end) && (ref.targetId === null || typeof ref.targetId === 'string' && ref.targetId.length <= 256)
      && (ref.endId === undefined || typeof ref.endId === 'string' && ref.endId.length <= 256)) ranges.set(ref.start, ref);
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
// Blank cells and text cells are skipped by ranges.
export type FormulaResult = { value: number; blank?: true } | { error: FormulaError; reference?: string; blank?: true };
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

export function readCellFormula(value: unknown): CellFormula | undefined {
  if (!value || typeof value !== 'object') return;
  const raw = value as Partial<CellFormula>;
  const input = typeof raw.input === 'string' ? raw.input.trim().slice(0, FORMULA_LIMIT) : '';
  const format = readResultFormat(raw.format);
  if (!input) return;
  return { input, references: bindFormula(input, [], readFormulaReferences(raw.references)), ...(format ? { format } : {}) };
}

/** Plain cell text as a number, accepting the thousands separators and dollar signs that spreadsheets paste. */
export function cellNumber(text: string) {
  const value = text.trim();
  return numericValue(/^[+-]?\$?\d{1,3}(,\d{3})*(\.\d+)?%?$/.test(value) || /^[+-]?\$\d+(\.\d+)?$/.test(value) ? value.replace(/[$,]/g, '') : value);
}

const precedenceOf = { '=': 1, '<>': 1, '<': 1, '<=': 1, '>': 1, '>=': 1, '+': 2, '-': 2, '*': 3, '/': 3 } as const;
const branchFunctions = { IF: [2, 3], IFERROR: [2, 2] } as const;
type NumericFunctionName = keyof typeof numericFunctions;
type BranchFunctionName = keyof typeof branchFunctions;
type ConditionalFunctionName = 'COUNTIF' | 'SUMIF' | 'AVERAGEIF';
interface RangeSize { rows: number; columns: number }
interface CellRange extends RangeSize { ids: string[] }
type RangeExpander = (ref: FormulaReference, size?: RangeSize) => CellRange | null;
type RangeExpression = { kind: 'range'; cells: CellRange | null; name: string };

type Expression =
  | { kind: 'number'; value: number }
  | { kind: 'reference'; targetId: string | null; name: string }
  | { kind: 'unary'; operator: string; operand: Expression }
  | { kind: 'binary'; operator: keyof typeof precedenceOf; left: Expression; right: Expression }
  | RangeExpression
  | { kind: 'call'; name: NumericFunctionName; args: Expression[] }
  | { kind: 'branch'; name: BranchFunctionName; args: Expression[] }
  | { kind: 'conditional'; name: ConditionalFunctionName; source: RangeExpression; target: RangeExpression; criterion: string | Expression };

class FormulaParser {
  private position = 0;
  private depth = 0;
  private bindings: Map<number, FormulaReference>;
  constructor(private items: Token[], refs: FormulaReference[], private expand?: RangeExpander) {
    this.bindings = new Map(refs.map(ref => [ref.start, ref]));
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
      const operator = this.items[this.position].text as keyof typeof precedenceOf;
      if (!Object.hasOwn(precedenceOf, operator) || precedenceOf[operator] <= precedence) break;
      this.position++;
      left = { kind: 'binary', operator, left, right: this.expression(precedenceOf[operator]) };
    }
    this.depth--;
    return left;
  }
  private operand(): Expression {
    const item = this.items[this.position++];
    if (!item) throw new Error('Expected a value.');
    if (item.kind === 'number') return { kind: 'number', value: numericValue(item.text) ?? Infinity };
    if (item.text === '+' || item.text === '-') return { kind: 'unary', operator: item.text, operand: this.expression(3) };
    if (item.text === '(') {
      const expression = this.expression(0);
      if (!this.take(')')) throw new Error('Expected a closing parenthesis.');
      return expression;
    }
    if (item.kind === 'name') {
      if (!this.take('(')) {
        const bound = this.bindings.get(item.start);
        if (bound?.endId || item.text.includes(':')) throw new Error('A range needs a function.');
        return { kind: 'reference', name: item.text, targetId: bound?.targetId ?? null };
      }
      return this.call(item.text.toUpperCase());
    }
    throw new Error('Expected a value.');
  }
  private call(name: string): Expression {
    if (name === 'COUNTIF' || name === 'SUMIF' || name === 'AVERAGEIF') return this.conditionalCall(name);
    if (Object.hasOwn(branchFunctions, name)) {
      const branch = name as BranchFunctionName, [min, max] = branchFunctions[branch];
      return { kind: 'branch', name: branch, args: this.arguments(min, max, 'none') };
    }
    if (!Object.hasOwn(numericFunctions, name)) throw new Error('Unknown function.');
    const numeric = name as NumericFunctionName, { min, max, ranges } = numericFunctions[numeric];
    return { kind: 'call', name: numeric, args: this.arguments(min, max, ranges) };
  }
  private arguments(min: number, max: number, ranges: 'all' | 'first' | 'none') {
    const args: Expression[] = [];
    if (!this.take(')')) {
      do {
        args.push(this.argument(ranges === 'all' || ranges === 'first' && args.length === 0));
      } while (this.take(','));
      if (!this.take(')')) throw new Error('Expected a closing parenthesis.');
    }
    if (args.length < min || args.length > max) throw new Error('Wrong number of arguments.');
    return args;
  }
  private argument(allowRange: boolean): Expression {
    const item = this.items[this.position], bound = item && this.bindings.get(item.start);
    if (allowRange && item?.kind === 'name' && (bound?.endId || item.text.includes(':'))) return this.range();
    return this.expression(0);
  }
  private range(size?: RangeSize): RangeExpression {
    const item = this.items[this.position++];
    if (item?.kind !== 'name') throw new Error('Expected a cell or range.');
    const bound = this.bindings.get(item.start);
    return { kind: 'range', name: item.text, cells: bound && this.expand ? this.expand(bound, size) : null };
  }
  private conditionalCall(name: ConditionalFunctionName): Expression {
    const source = this.range();
    if (!this.take(',')) throw new Error('Expected a criterion.');
    const token = this.items[this.position];
    const criterion = token?.kind === 'string'
      ? this.items[this.position++].text.slice(1, -1).replace(/""/g, '"') : this.expression(0);
    const target = name !== 'COUNTIF' && this.take(',') ? this.range(source.cells ?? undefined) : source;
    if (!this.take(')')) throw new Error('Expected a closing parenthesis.');
    return { kind: 'conditional', name, source, target, criterion };
  }
}

interface EvaluationContext {
  results: ReadonlyMap<string, FormulaResult>;
  cellText?: ReadonlyMap<string, string>;
}

function evaluate(expression: Expression, context: EvaluationContext): FormulaResult {
  const { results } = context;
  switch (expression.kind) {
    case 'number': return finiteResult(expression.value);
    case 'reference': {
      const result = expression.targetId ? results.get(expression.targetId) : undefined;
      if (!result) return { error: 'missing', reference: expression.name };
      return 'error' in result ? { error: result.error === 'empty' ? 'empty' : 'dependency', reference: expression.name } : { value: result.value };
    }
    case 'unary': {
      const value = evaluate(expression.operand, context);
      return 'error' in value ? value : finiteResult(expression.operator === '-' ? -value.value : value.value);
    }
    case 'binary': {
      const left = evaluate(expression.left, context);
      if ('error' in left) return left;
      const right = evaluate(expression.right, context);
      if ('error' in right) return right;
      const a = left.value, b = right.value;
      switch (expression.operator) {
        case '+': return finiteResult(a + b);
        case '-': return finiteResult(a - b);
        case '*': return finiteResult(a * b);
        case '/': return b === 0 ? { error: 'division' } : finiteResult(a / b);
        default: return finiteResult(Number(compare(a, expression.operator, b)));
      }
    }
    case 'range': return { error: 'syntax' };
    case 'branch': {
      const [first, second, third] = expression.args;
      const result = evaluate(first, context);
      if (expression.name === 'IFERROR') return 'error' in result ? evaluate(second, context) : result;
      if ('error' in result) return result;
      if (result.value) return evaluate(second, context);
      return third ? evaluate(third, context) : { value: 0 };
    }
    case 'conditional': return evaluateConditional(expression, context);
    case 'call': {
      const values: number[] = [];
      for (const argument of expression.args) {
        if (argument.kind === 'range') {
          if (!argument.cells) return { error: 'missing', reference: argument.name };
          for (const id of argument.cells.ids) {
            const result = results.get(id);
            if (!result || result.blank) continue;
            if ('error' in result) return { error: 'dependency', reference: argument.name };
            values.push(result.value);
          }
          continue;
        }
        const result = evaluate(argument, context);
        if ('error' in result) return result;
        values.push(result.value);
      }
      return numericFunctions[expression.name].calculate(values);
    }
  }
}

function criteriaMatcher(criterion: number | string): (value: number | string | null) => boolean {
  if (typeof criterion === 'number') return value => value === criterion;
  const prefix = comparisonPattern.exec(criterion)?.[0];
  const operator = (prefix ?? '=') as Comparison;
  const operand = criterion.slice(prefix?.length ?? 0);
  if (!operand && (operator === '=' || operator === '<>')) {
    return value => operator === '=' ? value === null : value !== null;
  }
  const number = numericValue(operand.trim());
  if (number !== null) {
    return value => typeof value === 'number' ? compare(value, operator, number) : operator === '<>' && value !== null;
  }
  const text = operand.toLowerCase();
  if (operator === '=' || operator === '<>') {
    const matches = wildcardMatcher(text);
    return value => value !== null && (typeof value === 'string' && matches(value.toLowerCase())) === (operator === '=');
  }
  return value => typeof value === 'string' && compare(value.toLowerCase(), operator, text);
}

function evaluateConditional(expression: Extract<Expression, { kind: 'conditional' }>, context: EvaluationContext): FormulaResult {
  const { source, target, criterion, name } = expression;
  if (!source.cells) return { error: 'missing', reference: source.name };
  if (!target.cells) return { error: 'missing', reference: target.name };
  const argument = typeof criterion === 'string' ? { value: criterion } : evaluate(criterion, context);
  if ('error' in argument) return argument;
  const matches = criteriaMatcher(argument.value);
  let count = 0, total = 0;
  for (let index = 0; index < source.cells.ids.length; index++) {
    const id = source.cells.ids[index], input = context.results.get(id);
    if (input && 'error' in input && !input.blank) continue;
    if (!matches(context.cellText?.get(id) ?? (input && !input.blank && 'value' in input ? input.value : null))) continue;
    if (name === 'COUNTIF') { count++; continue; }
    const value = context.results.get(target.cells.ids[index]);
    if (!value || value.blank) continue;
    if ('error' in value) return { error: 'dependency', reference: target.name };
    total += value.value;
    count++;
  }
  if (name === 'AVERAGEIF') return count ? finiteResult(total / count) : { error: 'division' };
  return finiteResult(name === 'COUNTIF' ? count : total);
}

function* expressionInputs(expression: Expression): Generator<string> {
  switch (expression.kind) {
    case 'number': return;
    case 'reference': if (expression.targetId) yield expression.targetId; return;
    case 'range': if (expression.cells) yield* expression.cells.ids; return;
    case 'unary': yield* expressionInputs(expression.operand); return;
    case 'binary': yield* expressionInputs(expression.left); yield* expressionInputs(expression.right); return;
    case 'call':
    case 'branch': for (const arg of expression.args) yield* expressionInputs(arg); return;
    case 'conditional':
      yield* expressionInputs(expression.source);
      if (expression.target !== expression.source) yield* expressionInputs(expression.target);
      if (typeof expression.criterion !== 'string') yield* expressionInputs(expression.criterion);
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

/** Lists the cells inside a range, following the current order of rows and columns. */
function rangeExpander(elements: Element[]): RangeExpander {
  const tables = new Map(tablesOf(elements).map(table => [table.id, table.table]));
  return (ref, size) => {
    const from = ref.targetId ? parseCellId(ref.targetId) : undefined, to = ref.endId ? parseCellId(ref.endId) : from;
    if (!from || !to || to.tableId !== from.tableId) return null;
    const data = tables.get(from.tableId);
    if (!data) return null;
    const position = (id: typeof from) => id.rowId === '*'
      ? { row: -1, column: data.columns.findIndex(track => track.id === id.columnId) }
      : indexOfKey(data, id.key);
    const a = position(from), b = position(to);
    if (!a || !b || a.column < 0 || b.column < 0 || (a.row < 0) !== (b.row < 0)) return null;
    const top = a.row < 0 ? 0 : Math.min(a.row, b.row), left = Math.min(a.column, b.column);
    const rows = size?.rows ?? (a.row < 0 ? data.rows.length : Math.abs(b.row - a.row) + 1);
    const columns = size?.columns ?? Math.abs(b.column - a.column) + 1;
    if (top + rows > data.rows.length || left + columns > data.columns.length) return null;
    const ids: string[] = [];
    for (let row = top; row < top + rows; row++) {
      for (let column = left; column < left + columns; column++) ids.push(cellId(from.tableId, keyAt(data, row, column)));
    }
    return { ids, rows, columns };
  };
}

type Source = NumberBlockData | FormulaTextData | CellFormula | string;
const formulaCache = new WeakMap<Element[], ReadonlyMap<string, FormulaResult>>();
const pageContexts = new WeakMap<ReadonlyMap<string, FormulaResult>, { expand: RangeExpander; cellText: Map<string, string> }>();
let lastInputs: Map<string, unknown> | undefined;
let lastResults: ReadonlyMap<string, FormulaResult> | undefined;

export function pageFormulaResults(elements: Element[]): ReadonlyMap<string, FormulaResult> {
  const cacheable = Object.isFrozen(elements);
  const cached = cacheable && formulaCache.get(elements);
  if (cached) return cached;
  const blocks = new Map<string, Source>();
  const rectangles = new Set<string>();
  for (const element of elements) if (isNumberBlock(element)) {
    blocks.set(element.id, element.numberBlock);
    if (element.type === 'rectangle') rectangles.add(element.id);
  }
  for (const element of elements) if (element.type === 'text' && element.formulaText) {
    const ownerId = element.containerId && rectangles.has(element.containerId) ? element.containerId : element.id;
    if (blocks.has(ownerId)) blocks.set(ownerId, element.formulaText);
  }
  const tables = new Map(tablesOf(elements).map(table => [table.id, table.table]));
  if (tables.size) for (const element of elements) {
    if (!isCellText(element) || !tables.has(element.containerId!)) continue;
    if (element.cell) blocks.set(element.id, element.cell);
    else if (element.text.trim()) blocks.set(element.id, element.text);
  }
  const inputs = new Map<string, unknown>([...blocks, ...tables]);
  if (cacheable && lastInputs && lastResults && lastInputs.size === inputs.size && [...inputs].every(([id, data]) => lastInputs!.get(id) === data)) {
    formulaCache.set(elements, lastResults);
    return lastResults;
  }
  const expressions = new Map<string, Expression>(), results = new Map<string, FormulaResult>(), edges = new Map<string, string[]>();
  const expand = rangeExpander(elements);
  const cellText = new Map<string, string>();
  for (const [tableId, data] of tables) for (let row = 0; row < data.rows.length; row++) for (let column = 0; column < data.columns.length; column++) {
    const id = cellId(tableId, keyAt(data, row, column));
    // A cell hidden under a merge keeps no content of its own.
    if (data.merges.length && covered(data, row, column)) blocks.delete(id);
    if (!blocks.has(id)) results.set(id, { value: 0, blank: true });
  }
  for (const [id, source] of blocks) {
    if (typeof source === 'string') {
      const value = cellNumber(source);
      edges.set(id, []);
      results.set(id, value === null ? { error: 'empty', blank: true } : { value });
      if (value === null) cellText.set(id, source);
      continue;
    }
    const data = 'source' in source ? singleFormulaInput(source) : source;
    edges.set(id, []);
    if (!data?.input.startsWith('=')) {
      const value = data ? numericValue(data.input) : null;
      results.set(id, value === null ? { error: data?.input ? 'syntax' : 'empty' } : { value });
      continue;
    }
    try {
      const expression = new FormulaParser(tokens(data.input), data.references, expand).parse();
      expressions.set(id, expression);
      const dependencies = new Set<string>();
      for (const target of expressionInputs(expression)) if (blocks.has(target)) dependencies.add(target);
      edges.set(id, [...dependencies]);
    } catch { results.set(id, { error: 'syntax' }); }
  }
  const order = evaluationOrder(edges);
  for (const id of cycleMembers(edges, order)) results.set(id, { error: 'cycle' });
  const context = { results, cellText };
  for (const id of order) if (!results.has(id)) results.set(id, evaluate(expressions.get(id)!, context));
  pageContexts.set(results, { expand, cellText });
  if (cacheable) {
    lastInputs = inputs; lastResults = results; formulaCache.set(elements, results);
  }
  return results;
}

const numberFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });
const usdFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const resultFormats = new Map<string, Intl.NumberFormat>();

export function evaluateFormula(input: string, references: FormulaReference[], results: ReadonlyMap<string, FormulaResult>): FormulaResult {
  try {
    const page = pageContexts.get(results);
    return evaluate(new FormulaParser(tokens(input), references, page?.expand).parse(), { results, cellText: page?.cellText });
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
