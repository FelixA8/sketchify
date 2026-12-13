import test from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import { bindFormula, editFormula, pageFormulaResults } from '../src/formulas.ts';
import { bindFormulaText, renderFormulaText } from '../src/formula-text.ts';
import { createFormulaRectangle } from '../src/number-blocks.ts';
import { createElement } from '../src/scene.ts';
import { sharePayload } from '../src/share-payload.ts';
import { cellId, createTableData, keyAt } from '../src/table.ts';
import { copyElements } from '../src/whiteboard/object-actions.ts';
import { createApp } from './helpers/app.mjs';

const ctx = createCanvas(10, 10).getContext('2d');
function table(name = 'table_1', rows = 3, columns = 3) {
  const element = createElement('table', 100, 100);
  element.table = createTableData(name, rows, columns);
  element.width = columns * 140; element.height = rows * 44;
  return element;
}
const idAt = (target, row, column) => cellId(target.id, keyAt(target.table, row, column));
const page = (name, elements, id = name) => ({ id, name, elements, layers: {}, background: '#ffffff', pan: { x: 0, y: 0 }, zoom: 1 });
function cell(elements, target, row, column, text, book) {
  const element = createElement('text', 0, 0, { fontSize: 20 });
  Object.assign(element, { id: idAt(target, row, column), containerId: target.id, text });
  if (text.startsWith('=')) element.cell = { input: text, references: bindFormula(text, elements, [], target.id, book) };
  elements.push(element);
  return element;
}

/** `Sales` holds 1, 2, 3 in column A; `Summary` reads them. */
function workbookOf(formula = '=Sales!B2', salesName = 'Sales') {
  const source = table(), sales = [source];
  [1, 2, 3].forEach((value, row) => cell(sales, source, row, 0, String(value)));
  cell(sales, source, 1, 1, '42');
  const target = table(), summary = [target];
  const pages = [page(salesName, sales, 'sales'), page('Summary', summary, 'summary')];
  const book = { pageId: 'summary', pages };
  const output = cell(summary, target, 0, 0, formula, book);
  return { source, sales, target, summary, pages, book, output, result: () => pageFormulaResults(summary, book).get(output.id) };
}

test('a page name reads cells, ranges, columns and named blocks from that page', () => {
  assert.equal(workbookOf('=Sales!B2').result().value, 42);
  assert.equal(workbookOf('=sales!b2+1').result().value, 43);
  assert.equal(workbookOf('=SUM(Sales!A1:A3)').result().value, 6);
  assert.equal(workbookOf('=SUM(Sales!A:A)').result().value, 6);
  assert.equal(workbookOf('=SUM(Sales!table_1.A1:A2, 10)').result().value, 13);
  assert.equal(workbookOf("='Q1 Sales'!B2", 'Q1 Sales').result().value, 42);
  assert.equal(workbookOf("=SUM('Bob''s [draft]'!A1:A3)", "Bob's [draft]").result().value, 6);
  const named = workbookOf('=1');
  named.sales.push(createFormulaRectangle({ x: 0, y: 0 }, 'price', '25'));
  const output = cell(named.summary, named.target, 1, 0, '=Sales!price*2', named.book);
  assert.equal(pageFormulaResults(named.summary, named.book).get(output.id).value, 50);
});

test('a page with several tables needs the table name, and unknown names are reported', () => {
  const data = workbookOf('=1'), second = table('table_2');
  data.sales.push(second);
  cell(data.sales, second, 0, 0, '7');
  const read = input => {
    const output = cell(data.summary, data.target, 2, 2, input, data.book);
    return pageFormulaResults(data.summary, data.book).get(output.id);
  };
  assert.equal(read('=Sales!A1').error, 'missing');
  data.summary.pop();
  assert.equal(read('=Sales!table_2.A1').value, 7);
  data.summary.pop();
  assert.equal(read('=Nowhere!A1').error, 'missing');
});

test('loops between pages are circular references', () => {
  const data = workbookOf('=Sales!C3');
  cell(data.sales, data.source, 2, 2, '=Summary!A1', { pageId: 'sales', pages: data.pages });
  assert.equal(data.result().error, 'cycle');
});

test('spelling follows the page and its tables', () => {
  const data = workbookOf('=SUM(Sales!A1:A3)');
  data.pages[0].name = 'Q1 Sales';
  const respell = () => editFormula(data.output.cell.input, data.output.cell.references, data.summary, data.target.id, data.book).input;
  assert.equal(respell(), "=SUM('Q1 Sales'!A1:A3)");
  data.sales.push(table('table_2'));
  assert.equal(respell(), "=SUM('Q1 Sales'!table_1.A1:A3)");
  data.pages.shift();
  assert.equal(respell(), '=SUM(#REF)');
});

test('inline text formulas read other pages', () => {
  const data = workbookOf();
  const source = { text: "Total [='Sales'!B2]", textSpans: [] };
  const label = createElement('text', 0, 0);
  Object.assign(label, source);
  label.formulaText = bindFormulaText(source, data.summary, [], [], data.book);
  data.summary.push(label);
  const results = pageFormulaResults(data.summary, data.book);
  assert.equal(renderFormulaText(label.formulaText, results).text, 'Total 42');
});

test('copies keep references to other pages', () => {
  const data = workbookOf();
  const [, pasted] = copyElements(data.summary, { x: 0, y: 0 }, [], { destination: [], samePage: false, from: 'summary', to: 'other' });
  assert.equal(pasted.cell.references[0].pageId, 'sales');
  assert.equal(pasted.cell.references[0].targetId, data.output.cell.references[0].targetId);
});

const KEY = 'sketchify.scene.v1';
const at = (x, y) => ({ clientX: x, clientY: y, button: 0, pointerId: 1, isPrimary: true });
function open(data, activePageId = 'summary') {
  const project = { type: 'sketchify', version: 1, name: 'Book', activePageId, pages: data.pages };
  const elements = data.pages.find(page => page.id === activePageId).elements;
  return createApp({ storageEntries: { [KEY]: JSON.stringify({ elements, project, local: { sidebar: true } }) } });
}
const saved = app => { app.scene(); return JSON.parse(app.window.localStorage.getItem(KEY)).project; };
const stored = (app, pageId, elementId) => saved(app).pages.find(page => page.id === pageId).elements.find(element => element.id === elementId);
const pageButton = (app, name) => [...app.document.querySelectorAll('.page-select')].find(button => button.textContent === name);
const menuItem = (app, label) => [...app.document.querySelectorAll('.table-menu button, .workspace-actions button')].find(button => button.textContent === label);
/** The first cell of a table at 100, 100. */
const firstCell = at(170, 122);
function typeInCell(app, point, text) {
  app.click(app.canvas, at(700, 600));
  app.click(app.canvas, point);
  app.key(text[0]); app.input(text); app.key('Enter');
}

test('editing the source page updates the other page before it is opened, with undo', () => {
  const data = workbookOf();
  const app = open(data, 'sales');
  assert.equal(stored(app, 'summary', data.output.id).text, '42');
  typeInCell(app, at(310, 166), '50');
  assert.equal(stored(app, 'summary', data.output.id).text, '50');
  app.click(app.get('undo-button'));
  assert.equal(stored(app, 'summary', data.output.id).text, '42');
  app.click(app.get('redo-button'));
  assert.equal(stored(app, 'summary', data.output.id).text, '50');
  const shared = sharePayload('Book', saved(app).pages, ctx);
  assert.ok(shared.pages[1].elements.some(element => element.text === '50'));
  assert.ok(!JSON.stringify(shared).includes('Sales!'));
});

test('typing a reference to another page calculates, and a rename respells it', () => {
  const data = workbookOf('=1');
  const app = open(data);
  typeInCell(app, firstCell, '=Sales!B2');
  assert.equal(stored(app, 'summary', data.output.id).text, '42');
  const rename = (from, to) => {
    app.dispatch(pageButton(app, from), 'dblclick');
    const input = app.document.querySelector('input[aria-label="Page name"]');
    input.value = to; app.dispatch(input, 'keydown', { key: 'Enter' });
  };
  rename('Sales', 'summary');
  assert.equal(saved(app).pages[0].name, 'Sales');
  rename('Sales', 'Q1 Sales');
  assert.equal(stored(app, 'summary', data.output.id).cell.input, "='Q1 Sales'!B2");
  assert.equal(stored(app, 'summary', data.output.id).text, '42');
});

test('the editor offers other pages and their items', () => {
  const data = workbookOf('=1');
  data.sales.push(createFormulaRectangle({ x: 500, y: 100 }, 'price', '25'));
  const app = open(data);
  app.click(app.canvas, firstCell);
  app.key('='); app.input('=Sal');
  const options = () => [...app.document.querySelectorAll('#formula-options code')].map(option => option.textContent);
  assert.deepEqual(options(), ['Sales!']);
  app.key('ArrowDown'); app.key('Enter');
  assert.equal(app.editor.textContent, '=Sales!');
  assert.deepEqual(options(), ['Sales!table_1', 'Sales!price']);
  app.key('ArrowDown'); app.key('ArrowDown'); app.key('Enter');
  assert.equal(app.editor.textContent, '=Sales!price');
  app.key('Enter');
  assert.equal(stored(app, 'summary', data.output.id).text, '25');
});

test('deleting a source row shrinks a range on another page, and undo restores it', () => {
  const data = workbookOf('=SUM(Sales!A1:A3)');
  const app = open(data, 'sales');
  app.click(app.canvas, at(170, 210));
  app.click(app.document.querySelector('[aria-label="Row 3 options"]'));
  app.click(menuItem(app, 'Delete row'));
  assert.equal(stored(app, 'summary', data.output.id).text, '3');
  assert.equal(stored(app, 'summary', data.output.id).cell.input, '=SUM(Sales!A1:A2)');
  app.click(app.get('undo-button'));
  assert.equal(stored(app, 'summary', data.output.id).text, '6');
  assert.equal(stored(app, 'summary', data.output.id).cell.input, '=SUM(Sales!A1:A3)');
  app.click(app.get('redo-button'));
  assert.equal(stored(app, 'summary', data.output.id).text, '3');
});

test('deleting a source page leaves an error, and a duplicated page keeps reading the original', () => {
  const data = workbookOf();
  const app = open(data);
  const action = (name, label) => {
    app.click(app.document.querySelector(`button[aria-label="Page actions for ${name}"]`));
    app.click(menuItem(app, label));
  };
  action('Summary', 'Duplicate');
  const copy = saved(app).pages.find(page => page.name === 'Summary copy');
  assert.equal(copy.elements.find(element => element.cell).text, '42');
  action('Sales', 'Delete page');
  app.click(app.get('confirm-delete-page'));
  assert.equal(stored(app, 'summary', data.output.id).text, 'Missing reference');
  assert.equal(stored(app, 'summary', data.output.id).cell.input, '=#REF');
});
