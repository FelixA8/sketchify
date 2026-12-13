import test from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import { fitBoundLabels } from '../src/bound-text.ts';
import { bindFormula, pageFormulaResults } from '../src/formulas.ts';
import { bindFormulaText, renderFormulaText, rewriteReferences } from '../src/formula-text.ts';
import { createFormulaRectangle, flattenNumberBlocks, flattenTables } from '../src/number-blocks.ts';
import { createElement, exportScene, importScene } from '../src/scene.ts';
import { renderPaths } from '../src/strokes.ts';
import {
  TABLE_MAX_ROWS, cellId, columnIndex, columnName, createTableData, insertTrack, keyAt, mergeCells, mergeRanges, moveTrack, parseTSV, readTableData, removeTrack, toTSV,
} from '../src/table.ts';
import { copyElements } from '../src/whiteboard/object-actions.ts';
import { sharePayload, readShare } from '../src/share-payload.ts';
import { createApp } from './helpers/app.mjs';

const ctx = createCanvas(10, 10).getContext('2d');
function table(name = 'budget', rows = 3, columns = 3) {
  const element = createElement('table', 0, 0);
  element.table = createTableData(name, rows, columns);
  element.width = columns * 140; element.height = rows * 44;
  return element;
}
const idAt = (target, row, column) => cellId(target.id, keyAt(target.table, row, column));
function cell(target, row, column, text, elements = [target]) {
  const element = createElement('text', 0, 0, { fontSize: 20 });
  Object.assign(element, { id: idAt(target, row, column), containerId: target.id, text });
  if (text.startsWith('=')) element.cell = { input: text, references: bindFormula(text, elements, [], target.id) };
  elements.push(element);
  return element;
}
const value = (elements, element) => pageFormulaResults(elements).get(element.id);

test('column names and spreadsheet text round trip', () => {
  assert.deepEqual([0, 25, 26, 51, 52].map(columnName), ['A', 'Z', 'AA', 'AZ', 'BA']);
  assert.equal(columnIndex('aa'), 26);
  const rows = [['a', 'b\tc'], ['multi\nline', 'say "hi"']];
  assert.deepEqual(parseTSV(toTSV(rows)), rows);
  assert.deepEqual(parseTSV('1\t2\r\n3\t4\r\n'), [['1', '2'], ['3', '4']]);
});

test('table tracks grow to 1,024 per axis and the saved format enforces the same limits', () => {
  const data = createTableData('large', 1023, 1023);
  for (const axis of ['row', 'column']) {
    assert.equal(insertTrack(data, axis, 1023), true);
    assert.equal(insertTrack(data, axis, 1024), false);
  }
  assert.deepEqual(readTableData(data), data);
  assert.equal(readTableData(createTableData('oversized', 1025, 1)), undefined);
  assert.equal(readTableData(createTableData('oversized', 1, 1025)), undefined);
});

test('formulas bind the final cell, column and row of a large table', () => {
  const large = table('large', 1024, 1024), elements = [large];
  cell(large, 1023, 1023, '5', elements);
  const last = columnName(1023);
  const sum = cell(large, 0, 0, `=${last}1024+SUM(${last}:${last})+SUM(${last}1023:${last}1024)`, elements);
  assert.equal(value(elements, sum).value, 15);
});

test('merges grow with inserted rows, shrink with deleted rows, and block moves that would split them', () => {
  const data = createTableData('t', 4, 4);
  mergeCells(data, { top: 1, left: 1, bottom: 2, right: 2 });
  assert.equal(moveTrack(data, 'row', 0, 1), false);
  assert.equal(moveTrack(data, 'row', 1, 1), true);
  insertTrack(data, 'row', 2);
  assert.deepEqual(mergeRanges(data), [{ top: 1, left: 1, bottom: 3, right: 2 }]);
  removeTrack(data, 'row', 1);
  assert.deepEqual(mergeRanges(data), [{ top: 1, left: 1, bottom: 2, right: 2 }]);
  removeTrack(data, 'column', 1); removeTrack(data, 'row', 2);
  assert.deepEqual(mergeRanges(data), []);
});

test('cell formulas resolve addresses, ranges, whole columns, blocks, and references from outside', () => {
  const budget = table(), rate = createFormulaRectangle({ x: 0, y: 0 }, 'rate', '10%'), elements = [budget, rate];
  cell(budget, 0, 0, 'Price', elements);
  cell(budget, 1, 0, '1,200', elements);
  cell(budget, 2, 0, '$300', elements);
  const sum = cell(budget, 0, 1, '=SUM(A:A)', elements);
  const average = cell(budget, 1, 1, '=AVERAGE(A1:A3)', elements);
  const count = cell(budget, 2, 1, '=COUNT(A1:A3, B3:C3)', elements);
  const tax = cell(budget, 0, 2, '=a2*rate', elements);
  const empty = cell(budget, 1, 2, '=C3+1', elements);
  assert.equal(value(elements, sum).value, 1500);
  assert.equal(value(elements, average).value, 750);
  assert.equal(value(elements, tax).value, 120);
  assert.equal(value(elements, empty).value, 1);
  assert.equal(value(elements, count).error, 'cycle');
  const outside = createFormulaRectangle({ x: 0, y: 0 }, 'total', '=SUM(budget.A2:A3)+budget.B1');
  outside.numberBlock.references = bindFormula(outside.numberBlock.input, [...elements, outside]);
  assert.equal(value([...elements, outside], outside).value, 3000);
});

test('statistical and conditional formulas use ranges, quoted criteria, and calculated cells', () => {
  const budget = table('budget', 28, 4), elements = [budget];
  ['Open', 'open [urgent]', 'Closed', 'A1*', '', 'A"B'].forEach((text, row) => cell(budget, row, 0, text, elements));
  ['10', '=4*5', '30', '25', '0', 'oops'].forEach((text, row) => cell(budget, row, 1, text, elements));
  cell(budget, 0, 2, '20', elements);
  cell(budget, 1, 2, '=B2*2', elements);
  cell(budget, 0, 3, '2', elements);
  const examples = [
    ['=COUNTIF(A1:A6,"open*")', 2], ['=COUNTIF(A1:A6,"A1~*")', 1], ['=COUNTIF(A1:A6,"A""B")', 1],
    ['=COUNTIF(A1:A6,"")', 1], ['=COUNTIF(A1:A6,"<>")', 5], ['=COUNTIF(A1,"op?n")', 1],
    ['=COUNTIF(B1:B6,">=20")', 3], ['=COUNTIF(B1:B6,C1)', 1], ['=COUNTIF(B1:B6,0)', 1],
    ['=SUMIF(A1:A6,"open*",C1)', 60], ['=AVERAGEIF(A1:A6,"open*",B1:B2)', 15],
    ['=SUMIF(B1:B6,">20")', 55], ['=AVERAGEIF(B1:B6,">100")', 'division'],
    ['=SUMIF(A1:A6,"open*",C26)', 'missing'], ['=SUMIF(A1:B2,"open*",C1)', 60],
    ['=LARGE(B1:B6,D1)', 25], ['=SMALL(B1:B6,2)', 10], ['=MEDIAN(B1:B6)', 20],
    ['=SUMSQ(B1:B6)', 2025], ['=AND(B1:B3)', 1], ['=VAR.P(B1:B3)', 200 / 3],
  ];
  const outputs = examples.map(([input], index) => cell(budget, index + 6, 3, input, elements));
  const source = { text: 'Urgent [=COUNTIF(budget.A1:A6,"open [urgent]")]' };
  const label = createElement('text', 0, 0);
  label.formulaText = bindFormulaText(source, elements, [], []);
  assert.equal(label.formulaText.references.length, 1);
  elements.push(label);
  const restored = importScene(exportScene(elements), true).elements;
  for (const scene of [elements, restored]) {
    const results = pageFormulaResults(scene);
    for (const [index, [input, expected]] of examples.entries()) {
      const result = results.get(outputs[index].id);
      if (typeof expected === 'number') assert.ok(Math.abs(result.value - expected) < 1e-12, input);
      else assert.equal(result.error, expected, input);
    }
    assert.equal(renderFormulaText(scene.at(-1).formulaText, results).text, 'Urgent 1');
  }
});

test('conditional totals track dependencies beyond the explicitly referenced anchor', () => {
  const budget = table(), elements = [budget];
  cell(budget, 0, 0, 'yes', elements);
  cell(budget, 1, 0, 'yes', elements);
  cell(budget, 0, 1, '5', elements);
  const self = cell(budget, 1, 1, '=SUMIF(A1:A2,"yes",B1)', elements);
  assert.equal(value(elements, self).error, 'cycle');
});

test('a column range that contains its own formula is a circular reference', () => {
  const budget = table(), elements = [budget];
  const self = cell(budget, 0, 0, '=SUM(A:A)', elements);
  assert.equal(value(elements, self).error, 'cycle');
});

test('references follow their cells through inserts and renames, and mark deleted cells', () => {
  const budget = table(), elements = [budget];
  cell(budget, 0, 0, '4', elements);
  const formula = cell(budget, 1, 1, '=A1*2', elements);
  const outside = createFormulaRectangle({ x: 0, y: 0 }, 'copy', '=budget.A1'); elements.push(outside);
  outside.numberBlock.references = bindFormula(outside.numberBlock.input, elements);
  insertTrack(budget.table, 'row', 0); insertTrack(budget.table, 'column', 0);
  budget.table.name = 'plan';
  rewriteReferences(elements);
  assert.equal(formula.cell.input, '=B2*2');
  assert.equal(outside.numberBlock.input, '=plan.B2');
  assert.equal(value(elements, formula).value, 8);
  removeTrack(budget.table, 'row', 1);
  elements.splice(elements.findIndex(element => element.text === '4'), 1);
  rewriteReferences(elements);
  assert.equal(formula.cell.input, '=#REF*2');
  assert.equal(value(elements, formula).error, 'missing');
});

test('cell text is placed in its cell, grows its row, and follows rotation', () => {
  const budget = table(), elements = [budget];
  const text = cell(budget, 1, 1, 'a long value that needs several lines to fit inside one cell', elements);
  fitBoundLabels(elements, ctx);
  assert.ok(budget.table.rows[1].size > 44);
  assert.equal(budget.height, budget.table.rows.reduce((sum, row) => sum + row.size, 0));
  assert.ok(text.x >= 140 && text.x + text.width <= 280);
  budget.angle = Math.PI / 2;
  fitBoundLabels(elements, ctx);
  assert.equal(text.angle, budget.angle);
});

test('import validates table data and drops formula input from untrusted scenes', () => {
  assert.equal(readTableData({ rows: [], columns: [] }), undefined);
  assert.equal(readTableData({ rows: Array.from({ length: TABLE_MAX_ROWS + 1 }, (_, index) => ({ id: 'r' + index, size: 40 })), columns: [{ id: 'c', size: 40 }] }), undefined);
  const data = readTableData({ name: 'x y', rows: [{ id: 'r', size: -5 }], columns: [{ id: 'c', size: 9e9 }], fills: { 'r.c': 'url(x)', 'no.no': '#fff' }, merges: [{ from: 'r.c', to: 'r.c' }] });
  assert.deepEqual(data, { name: '', rows: [{ id: 'r', size: 24 }], columns: [{ id: 'c', size: 2000 }], fills: {}, merges: [] });
  const budget = table(), elements = [budget];
  cell(budget, 0, 0, '=1+1', elements);
  assert.equal(importScene({ elements }, true).elements[1].cell.input, '=1+1');
  assert.equal(importScene({ elements }).elements[1].cell, undefined);
  assert.equal(importScene({ elements: [{ ...budget, table: { rows: 1 } }] }).skipped, 1);
});

test('copies rebuild cell ids and point references at the copied table', () => {
  const budget = table(), elements = [budget];
  cell(budget, 0, 0, '5', elements);
  cell(budget, 0, 1, '=A1+SUM(A1:A2)', elements);
  const copies = copyElements(elements, { x: 20, y: 20 }, [], { destination: elements, samePage: true });
  const [copy, first, formula] = copies;
  assert.equal(copy.table.name, 'budget_2');
  assert.equal(first.id, idAt(copy, 0, 0));
  assert.equal(formula.containerId, copy.id);
  assert.deepEqual(formula.cell.references.map(ref => ref.targetId), [idAt(copy, 0, 0), idAt(copy, 0, 0)]);
  assert.equal(value([...elements, ...copies], formula).value, 10);
});

test('exports keep the grid, and shares carry results without formulas', () => {
  const budget = table(), elements = [budget];
  budget.table.fills[keyAt(budget.table, 0, 0)] = '#ffec99';
  const formula = cell(budget, 0, 0, '=2*3', elements);
  formula.text = '6';
  assert.ok(renderPaths(budget).length > 4);
  const flat = flattenTables(flattenNumberBlocks(elements, ctx, true));
  assert.ok(flat.every(element => ['rectangle', 'line', 'text'].includes(element.type)));
  assert.equal(importScene(exportScene(flat)).skipped, 0);
  assert.equal(flat.filter(element => element.type === 'line').length, 8);
  const shared = readShare(sharePayload('x', [{ id: 'p', name: 'p', elements, layers: {}, background: '#ffffff', pan: { x: 0, y: 0 }, zoom: 1 }], ctx));
  assert.deepEqual(shared.pages[0].elements.map(element => element.type), ['table', 'text']);
  assert.ok(!JSON.stringify(shared).includes('=2*3'));
});

const at = (x, y) => ({ clientX: x, clientY: y, button: 0, pointerId: 1, isPrimary: true });
const tableOf = scene => scene.find(element => element.type === 'table');
const texts = scene => scene.filter(element => element.type === 'text').map(element => element.text);
/** A 3 × 3 table of 140 × 44 cells with its top left corner at 100, 100. */
function insertTable(app) {
  app.tool('table');
  app.click(app.canvas, at(100, 100));
  return app;
}

test('a table is placed with one click, edited with the keyboard, and calculates formulas', () => {
  const app = insertTable(createApp());
  assert.equal(app.scene().length, 1);
  assert.deepEqual([tableOf(app.scene()).width, tableOf(app.scene()).height], [420, 132]);
  app.click(app.canvas, at(170, 122));
  app.key('4'); app.key('Enter');
  app.key('2'); app.key('Enter');
  app.key('='); app.input('=SUM(A1:A2)'); app.key('Enter');
  assert.deepEqual(texts(app.scene()), ['4', '2', '6']);
  app.key('ArrowUp'); app.key('ArrowUp'); app.key('Delete');
  assert.deepEqual(texts(app.scene()), ['2', '2']);
});

test('rows and columns are added from the grid lines and removed from the menu, with undo', () => {
  const app = insertTable(createApp());
  app.dispatch(app.canvas, 'pointermove', at(240, 96));
  app.click(app.document.querySelector('[aria-label="Insert column at position 2"]'));
  assert.equal(tableOf(app.scene()).table.columns.length, 4);
  // The button stays for the next click, without moving the pointer again.
  app.click(app.document.querySelector('[aria-label="Insert column at position 2"]'));
  assert.equal(tableOf(app.scene()).table.columns.length, 5);
  app.click(app.canvas, at(170, 122));
  app.click(app.document.querySelector('[aria-label="Row 1 options"]'));
  app.click([...app.document.querySelectorAll('.table-menu button')].find(button => button.textContent === 'Delete row'));
  assert.equal(tableOf(app.scene()).table.rows.length, 2);
  app.key('z', { ctrlKey: true });
  assert.equal(tableOf(app.scene()).table.rows.length, 3);
});

test('dragging across cells merges them, and tabbed text pastes into new rows', () => {
  const app = insertTable(createApp());
  app.dispatch(app.canvas, 'pointerdown', at(170, 122));
  app.dispatch(app.canvas, 'pointermove', at(310, 166));
  app.dispatch(app.canvas, 'pointerup', at(310, 166));
  app.dispatch(app.canvas, 'contextmenu', at(170, 122));
  app.click([...app.document.querySelectorAll('.table-menu button')].find(button => button.textContent === 'Merge cells'));
  assert.equal(tableOf(app.scene()).table.merges.length, 1);
  app.click(app.canvas, at(170, 210));
  app.dispatch(app.document, 'paste', { clipboardData: { items: [], files: [], getData: () => 'a\tb\nc\t=1+2' } });
  const scene = app.scene();
  assert.equal(tableOf(scene).table.rows.length, 4);
  assert.deepEqual(texts(scene), ['a', 'b', 'c', '3']);
});

test('picking another range replaces the whole address, not only its last cell', () => {
  const app = insertTable(createApp());
  app.tool('text');
  app.click(app.canvas, at(100, 400));
  app.input('=');
  const drag = (from, to) => {
    app.dispatch(app.canvas, 'pointerdown', from);
    app.dispatch(app.canvas, 'pointermove', to);
    app.dispatch(app.canvas, 'pointerup', to);
  };
  drag(at(170, 122), at(170, 210));
  assert.equal(app.editor.textContent, '=table_1.A1:A3');
  drag(at(310, 122), at(310, 210));
  assert.equal(app.editor.textContent, '=table_1.B1:B3');
  app.click(app.canvas, at(450, 122));
  assert.equal(app.editor.textContent, '=table_1.C1');
  app.input('=SUM(table_1.A1:A3, ');
  drag(at(310, 122), at(310, 210));
  assert.equal(app.editor.textContent, '=SUM(table_1.A1:A3, table_1.B1:B3');
});

test('one click highlights a cell, while dragging an unselected table moves it', () => {
  const app = insertTable(createApp());
  app.click(app.canvas, at(700, 600));
  app.click(app.canvas, at(310, 166));
  app.key('7'); app.key('Enter');
  const [text] = app.scene().filter(element => element.type === 'text');
  assert.equal(text.id, cellId(tableOf(app.scene()).id, keyAt(tableOf(app.scene()).table, 1, 1)));
  app.key('Escape'); app.click(app.canvas, at(700, 600));
  app.dispatch(app.canvas, 'pointerdown', at(170, 122));
  app.dispatch(app.canvas, 'pointermove', at(200, 152));
  app.dispatch(app.canvas, 'pointerup', at(200, 152));
  assert.deepEqual([tableOf(app.scene()).x, tableOf(app.scene()).y], [130, 130]);
});

test('dragging an inner line resizes its two neighbors and leaves the table edges in place', () => {
  const app = insertTable(createApp());
  app.click(app.canvas, at(700, 600));
  const drag = (from, to) => {
    app.dispatch(app.canvas, 'pointerdown', from);
    app.dispatch(app.canvas, 'pointermove', to);
    app.dispatch(app.canvas, 'pointerup', to);
    return tableOf(app.scene());
  };
  // The line above the last row, dragged on a table that is not selected yet.
  const table = drag(at(170, 188), at(170, 208));
  assert.deepEqual(table.table.rows.map(row => row.size), [44, 64, 24]);
  assert.deepEqual([table.x, table.y, table.width, table.height], [100, 100, 420, 132]);
  assert.deepEqual(drag(at(240, 122), at(270, 122)).table.columns.map(column => column.size), [170, 110, 140]);
});
