import { useLayoutEffect, useRef, useState } from 'react';
import { RESULT_CURRENCIES, displayNumber, editFormula, formatFormulaResult, formulaErrorMessage, isNumberBlock, pageFormulaResults, type ResultStyle } from '../formulas';
import { editFormulaText, inlineFormulas, singleFormulaInput } from '../formula-text';
import type { Element } from '../types';
import { useBoard } from './context';
import { layerModel } from './layers';
import { workbook } from './project';
import { parseCellId } from '../table';
import { formulaSuggestions, referenceName } from './number-session';
import { Icon } from './Icon';

export function FormulaSuggestions() {
  const { state: s, run } = useBoard(), draft = s.editing?.formula;
  const active = draft?.active ?? -1;
  const suggestions = formulaSuggestions(s);
  const option = useRef<HTMLLIElement>(null);
  const { hidden } = layerModel(s.elements, s.layers);
  useLayoutEffect(() => {
    option.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [active]);
  useLayoutEffect(() => {
    if (draft) run(a => a.text.positionFormulaSuggestions());
  }, [draft, suggestions.length, run]);
  return <div id="formula-suggestions" className="surface formula-suggestions" hidden={!draft}
    onPointerDown={event => { if (!(event.target as HTMLElement).closest('select')) event.preventDefault(); }}
    onKeyDown={event => {
      if (event.key === 'Escape') {
        event.stopPropagation(); event.preventDefault();
        run(a => { a.get('text-editor').focus({ preventScroll: true }); a.text.formatting(); });
      }
    }}>
    {!!suggestions.length && <ul className="number-options" id="formula-options" role="listbox" aria-label="Formula references">
      {suggestions.map((item, i) => <li ref={i === active ? option : undefined} key={item.id} id={`formula-option-${i}`}
        role="option" aria-selected={i === active} onClick={() => run(a => a.numbers.pick(item))}>
        <code>{'label' in item ? item.label : referenceName(item)}</code>
        {hidden.has(item.id) && <span>Hidden</span>}
      </li>)}
    </ul>}
    {draft && <FormulaActions key={draft.inline?.start ?? 'standalone'} />}
  </div>;
}

function FormulaActions() {
  const { state: s, run } = useBoard();
  const [open, setOpen] = useState(false);
  const draft = s.editing?.formula, data = s.editing?.formulaData;
  const stored = draft?.inline ? data?.formats.find(entry => entry.start === draft.inline?.start)?.format : data?.format;
  const format = stored === 'usd' ? { style: 'USD' as const } : stored ?? { style: 'number' as const };
  useLayoutEffect(() => {
    run(a => a.text.positionFormulaSuggestions());
  }, [open, run]);
  return <>
    <div className="formula-actions">
      <button type="button" aria-expanded={open} aria-controls="formula-format-fields" onClick={() => setOpen(!open)}><Icon name="chevron" />Format result</button>
      <button type="button" onClick={() => run(a => { a.text.finish(); a.canvas.focus(); })}>Done</button>
    </div>
    <div className="formula-format-fields" id="formula-format-fields" hidden={!open}>
      <label>Format <select value={format.style} onChange={event => {
        const style = event.target.value as ResultStyle;
        run(a => a.text.setResultFormat({ ...format, style }));
      }}>
        <option value="number">Number</option><option value="percent">Percentage</option>
        {RESULT_CURRENCIES.map(currency => <option key={currency} value={currency}>{currency}</option>)}
      </select></label>
      <label>Decimal places <select value={format.decimals ?? ''} onChange={event => {
        const value = event.target.value;
        run(a => a.text.setResultFormat({ style: format.style, ...(value === '' ? {} : { decimals: Number(value) }) }));
      }}>
        <option value="">Auto</option>{[0, 1, 2, 3, 4, 5, 6].map(value => <option key={value}>{value}</option>)}
      </select></label>
    </div>
  </>;
}

export function NumberProperties({ item }: { item: Element }) {
  const { state: s } = useBoard();
  const layers = layerModel(s.elements, s.layers), data = item.numberBlock;
  const label = item.type === 'rectangle' ? s.elements.find(element => element.type === 'text' && element.containerId === item.id) : item;
  const book = workbook(s);
  const template = label?.formulaText && editFormulaText(label.formulaText, s.elements, book);
  const inline = singleFormulaInput(template);
  const result = data && (inline ?? data).input ? pageFormulaResults(s.elements, book).get(item.id) : undefined;
  const source = template ? { input: template.source.text, references: template.references }
    : data?.input.startsWith('=') ? editFormula(data.input, data.references, s.elements, undefined, book) : undefined;
  const expressions = template ? inlineFormulas(template.source.text).map(({ start, end }) => template.source.text.slice(start, end))
    : source ? [source.input] : [];
  const targets = new Set(s.elements.filter(isNumberBlock).map(element => element.id));
  const issues = new Set(source?.references.flatMap(({ targetId, pageId, start, end }) => {
    const name = source.input.slice(start, end);
    if (pageId !== undefined && pageId !== s.activePageId) {
      const page = book.pages.find(page => page.id === pageId), cell = targetId && parseCellId(targetId);
      return page?.elements.some(element => element.id === (cell ? cell.tableId : targetId)) ? [] : [`${name} (missing)`];
    }
    if (!targetId || !targets.has(targetId)) return [`${name} (missing)`];
    return layers.hidden.has(targetId) ? [`${name} (hidden)`] : [];
  }));
  if (!result && !expressions.length && !issues.size) return null;
  const error = result && 'error' in result ? formulaErrorMessage(result) : undefined;
  return <div className="prop-section number-properties">
    {result && isNumberBlock(item) && <p role="status" aria-label={data?.name + ' result'} className={error ? 'error-message' : 'formula-result'}>
      {error ? <><span className="error-message-icon" aria-hidden="true">!</span><span>{error}</span></>
        : inline ? formatFormulaResult(result, inline.format) : displayNumber(item, result)}
    </p>}
    {!!expressions.length && <dl className="formula-source">
      <dt className="prop-label">{expressions.length === 1 ? 'Formula' : 'Formulas'}</dt>
      {expressions.map((expression, index) => <dd key={index}><code>{expression}</code></dd>)}
    </dl>}
    {!!issues.size && <ul className="formula-source-status" aria-label="Reference status">{[...issues].map(issue => <li key={issue}>{issue}</li>)}</ul>}
  </div>;
}
