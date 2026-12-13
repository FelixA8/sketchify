import type { FormulaResult } from './formulas';

type NumericFunction = {
  min: number;
  max: number;
  ranges: 'all' | 'first' | 'none';
  calculate: (values: number[]) => FormulaResult;
};

export const finiteResult = (value: number): FormulaResult => Number.isFinite(value) ? { value } : { error: 'range' };

const divisionError: FormulaResult = { error: 'division' };
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const aggregate = (calculate: NumericFunction['calculate']): NumericFunction => ({
  min: 1, max: Infinity, ranges: 'all', calculate,
});
const scalar = (min: number, max: number, calculate: (values: number[]) => number | FormulaResult): NumericFunction => ({
  min, max, ranges: 'none',
  calculate(values) {
    const result = calculate(values);
    return typeof result === 'number' ? finiteResult(result === 0 ? 0 : result) : result;
  },
});

function shiftDecimal(value: number, places: number) {
  const [digits, exponent = '0'] = String(value).split('e');
  return Number(digits + 'e' + (Number(exponent) + places));
}

function round(value: number, places: number, integer: (value: number) => number) {
  if (!value) return 0;
  const digits = Math.max(-309, Math.min(324, Math.trunc(places)));
  const scaled = shiftDecimal(Math.abs(value), digits);
  if (!Number.isFinite(scaled)) return value;
  const rounded = integer(scaled || Number.MIN_VALUE);
  return Math.sign(value) * shiftDecimal(rounded, -digits);
}

function roundToMultiple(value: number, significance: number, integer: (value: number) => number) {
  const step = Math.abs(significance);
  if (!step) return 0;
  const quotient = value / step || Math.sign(value) * Number.MIN_VALUE;
  if (!Number.isFinite(quotient)) return value;
  const nearest = Math.round(quotient);
  const multiple = nearest && Math.abs(quotient - nearest) <= Number.EPSILON * Math.abs(quotient)
    ? nearest : integer(quotient);
  const product = multiple * step;
  if (!Number.isFinite(product)) return product;
  const [digits, exponent = '0'] = String(step).split('e');
  const places = (digits.split('.')[1]?.length ?? 0) - Number(exponent);
  return round(product, places, Math.round);
}

function extremum(values: number[], select: (a: number, b: number) => number) {
  return values.length ? values.reduce((best, value) => select(best, value)) : 0;
}

function median(values: number[]) {
  if (!values.length) return { error: 'range' } as const;
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  if (values.length % 2) return finiteResult(values[middle]);
  const low = values[middle - 1], high = values[middle], difference = high - low;
  return finiteResult(Number.isFinite(difference) ? low + difference / 2 : low / 2 + high / 2);
}

function rank(descending: boolean): NumericFunction {
  return {
    min: 2, max: 2, ranges: 'first',
    calculate(values) {
      const position = Math.trunc(values.pop()!);
      if (position < 1 || position > values.length) return { error: 'range' };
      values.sort(descending ? (a, b) => b - a : (a, b) => a - b);
      return finiteResult(values[position - 1]);
    },
  };
}

function dispersion(sample: boolean, standardDeviation: boolean): NumericFunction {
  return aggregate(values => {
    const divisor = values.length - Number(sample);
    if (divisor <= 0) return divisionError;
    const scale = values.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0);
    if (!scale) return finiteResult(0);
    // Scaling before squaring keeps a finite standard deviation representable even when its variance overflows.
    const origin = values[0] / scale;
    const meanOffset = values.reduce((total, value) => total + (value / scale - origin), 0) / values.length;
    const squared = values.reduce((total, value) => total + (value / scale - origin - meanOffset) ** 2, 0);
    const deviation = Math.sqrt(squared / divisor) * scale;
    return finiteResult(standardDeviation ? deviation : deviation ** 2);
  });
}

export const numericFunctions = {
  SUM: aggregate(values => finiteResult(sum(values))),
  MIN: aggregate(values => finiteResult(extremum(values, Math.min))),
  MAX: aggregate(values => finiteResult(extremum(values, Math.max))),
  AVERAGE: aggregate(values => values.length ? finiteResult(sum(values) / values.length) : divisionError),
  COUNT: aggregate(values => finiteResult(values.length)),
  ABS: scalar(1, 1, ([value]) => Math.abs(value)),
  SIGN: scalar(1, 1, ([value]) => Math.sign(value)),
  INT: scalar(1, 1, ([value]) => Math.floor(value)),
  TRUNC: scalar(1, 2, ([value, digits = 0]) => round(value, digits, Math.floor)),
  MOD: scalar(2, 2, ([value, divisor]) => {
    if (!divisor) return divisionError;
    const remainder = value % divisor;
    return remainder && Math.sign(remainder) !== Math.sign(divisor) ? remainder + divisor : remainder;
  }),
  POWER: scalar(2, 2, ([base, exponent]) => {
    if (base !== 0 || exponent > 0) return base ** exponent;
    return exponent < 0 ? divisionError : NaN;
  }),
  SQRT: scalar(1, 1, ([value]) => Math.sqrt(value)),
  EXP: scalar(1, 1, ([value]) => Math.exp(value)),
  LN: scalar(1, 1, ([value]) => Math.log(value)),
  LOG: scalar(1, 2, ([value, base = 10]) => {
    if (base <= 0 || base === 1) return NaN;
    return base === 10 ? Math.log10(value) : Math.log(value) / Math.log(base);
  }),
  LOG10: scalar(1, 1, ([value]) => Math.log10(value)),
  PI: scalar(0, 0, () => Math.PI),
  ROUND: scalar(2, 2, ([value, digits]) => round(value, digits, Math.round)),
  ROUNDUP: scalar(2, 2, ([value, digits]) => round(value, digits, Math.ceil)),
  ROUNDDOWN: scalar(2, 2, ([value, digits]) => round(value, digits, Math.floor)),
  'CEILING.MATH': scalar(1, 3, ([value, significance = 1, mode = 0]) =>
    roundToMultiple(value, significance, value < 0 && mode ? Math.floor : Math.ceil)),
  'FLOOR.MATH': scalar(1, 3, ([value, significance = 1, mode = 0]) =>
    roundToMultiple(value, significance, value < 0 && mode ? Math.ceil : Math.floor)),
  PRODUCT: aggregate(values => finiteResult(values.length ? values.reduce((product, value) => product * value, 1) : 0)),
  SUMSQ: aggregate(values => finiteResult(values.reduce((total, value) => total + value ** 2, 0))),
  MEDIAN: aggregate(median),
  LARGE: rank(true),
  SMALL: rank(false),
  'STDEV.S': dispersion(true, true),
  'STDEV.P': dispersion(false, true),
  'VAR.S': dispersion(true, false),
  'VAR.P': dispersion(false, false),
  AND: aggregate(values => values.length ? finiteResult(Number(values.every(Boolean))) : { error: 'syntax' }),
  OR: aggregate(values => values.length ? finiteResult(Number(values.some(Boolean))) : { error: 'syntax' }),
  XOR: aggregate(values => values.length ? finiteResult(values.filter(Boolean).length % 2) : { error: 'syntax' }),
  NOT: scalar(1, 1, ([value]) => Number(!value)),
} satisfies Record<string, NumericFunction>;

export type Comparison = '=' | '<>' | '<' | '<=' | '>' | '>=';
export const comparisonPattern = /^(<>|<=|>=|[<>=])/;

export function compare(left: number | string, operator: Comparison, right: number | string) {
  switch (operator) {
    case '=': return left === right;
    case '<>': return left !== right;
    case '<': return left < right;
    case '<=': return left <= right;
    case '>': return left > right;
    case '>=': return left >= right;
  }
}

export function wildcardMatcher(pattern: string) {
  const wildcard = /~[?*~]|[?*]|[^]/gu;
  const parts = pattern.match(wildcard) ?? [];
  if (!parts.some(part => part === '*' || part === '?' || part.startsWith('~') && part.length > 1)) {
    return (value: string) => value === pattern;
  }
  return (value: string) => {
    const characters = [...value];
    let index = 0, part = 0, star = -1, restart = 0;
    while (index < characters.length) {
      const token = parts[part];
      if (token === '*') {
        star = part++;
        restart = index;
      } else if (token === '?' || (token?.length === 2 && token[0] === '~' ? token[1] : token) === characters[index]) {
        part++;
        index++;
      } else if (star >= 0) {
        part = star + 1;
        index = ++restart;
      } else return false;
    }
    while (parts[part] === '*') part++;
    return part === parts.length;
  };
}
