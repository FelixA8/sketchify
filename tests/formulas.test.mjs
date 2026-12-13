import test from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import { assignFormulaName, bindFormula, changedFormulaText, displayNumber, editFormula, evaluateFormula, FORMULA_LIMIT, NAME_LIMIT, pageFormulaResults, replaceFormulaText } from '../src/formulas.ts';
import { createFormulaRectangle, flattenNumberBlocks } from '../src/number-blocks.ts';
import { createElement, exportScene, importScene } from '../src/scene.ts';
import { bindFormulaText, editFormulaText, renderFormulaText } from '../src/formula-text.ts';
import { copyElements } from '../src/whiteboard/object-actions.ts';
import { projectData, readProject } from '../src/whiteboard/project.ts';
import { createStore } from '../src/whiteboard/store.ts';
import { loadStorage, storedScene } from '../src/whiteboard/persistence.ts';
import { createApp } from './helpers/app.mjs';

const block = (name, input) => createFormulaRectangle({ x: 0, y: 0 }, name, input);
const bind = elements => {
  for (const element of elements) element.numberBlock.references = bindFormula(element.numberBlock.input, elements);
  return elements;
};
const values = elements => {
  const results = pageFormulaResults(elements);
  return elements.map(element => results.get(element.id));
};
const result = (elements, element) => pageFormulaResults(elements).get(element.id);

test('formula arithmetic respects precedence, signed values, percentages, and full-precision chains', () => {
  const scene = bind([
    block('a', '30'), block('b', '20'), block('ratio', '3%'),
    block('total', '=a+B'), block('difference', '=a-b'), block('ops', '=-(a+b)*2 + 7/2'),
    block('functions', '=sum(min(a,b),-max(a,b),ratio*10000, +.5)'),
    block('fraction', '=1/3'), block('whole', '=fraction*3'), block('new_signups', '=10000*3%'),
  ]);
  assert.deepEqual(values(scene).map(value => value.value), [30, 20, .03, 50, 10, -96.5, 290.5, 1 / 3, 1, 300]);
  assert.equal(displayNumber(scene[2], result(scene, scene[2])), '3%');
  assert.equal(displayNumber(scene[7], result(scene, scene[7])), '0.333333');
});

test('Excel math, rounding, and statistics functions evaluate numeric arguments', () => {
  const examples = [
    ['ABS(-12)', 12], ['SIGN(-.04)', -1], ['INT(-1.1)', -2], ['TRUNC(-12.39,1)', -12.3],
    ['TRUNC(-1.9)', -1], ['MOD(-3,2)', 1], ['MOD(3,-2)', -1], ['POWER(3,4)', 81],
    ['SQRT(81)', 9], ['EXP(1)', Math.E], ['LN(EXP(1))', 1], ['LOG(100)', 2], ['LOG(8,2)', 3],
    ['LOG10(.001)', -3], ['PI()', Math.PI], ['ROUND(1.005,2)', 1.01], ['ROUND(-2.5,0)', -3],
    ['ROUND(125,-1)', 130], ['ROUNDUP(-0.01,0)', -1], ['ROUNDUP(2.3,1)', 2.3],
    ['ROUNDDOWN(-19,-1)', -10], ['ceiling.math(-6.3,1)', -6], ['CEILING.MATH(-6.3,1,1)', -7],
    ['FLOOR.MATH(-6.3,1)', -7], ['FLOOR.MATH(-6.3,1,1)', -6], ['FLOOR.MATH(1.2,.1)=1.2', 1],
    ['PRODUCT(2,3,4)', 24], ['SUMSQ(3,4)', 25], ['MEDIAN(9,1,5,3)', 4],
    ['LARGE(9,2)', 'range'], ['SMALL(9,1)', 9], ['STDEV.S(2,4,6)', 2],
    ['STDEV.P(2,6)', 2], ['VAR.S(2,4,6)', 4], ['VAR.P(2,6)', 4],
    ['SQRT(-1)', 'range'], ['MOD(1,0)', 'division'], ['POWER(0,-1)', 'division'], ['LOG(10,0)', 'range'],
    ['STDEV.S(2)', 'division'], ['ABS(1,2)', 'syntax'], ['PI(1)', 'syntax'], ['ROUND(1)', 'syntax'],
  ];
  for (const [formula, expected] of examples) {
    const result = evaluateFormula('=' + formula, [], new Map());
    if (typeof expected === 'number') {
      assert.ok('value' in result && Math.abs(result.value - expected) <= Math.abs(expected) * 1e-14, formula);
    } else assert.equal(result.error, expected, formula);
  }
});

test('logical functions use numeric comparisons and only evaluate the selected IF branch', () => {
  const examples = [
    ['IF(3*2>=2+4,12,0)', 12], ['IF(-1>0,7)', 0], ['IF(2=2,7,1/0)', 7],
    ['IF(1<>1,missing,4)', 4], ['IFERROR(1/0,5)', 5], ['IFERROR(3,missing)', 3],
    ['AND(2<3,3<=3,2<>1)', 1], ['AND(3>4,1)', 0], ['OR(0,-1)', 1],
    ['XOR(1,1,0)', 0], ['XOR(1,1,1)', 1], ['NOT(0)', 1], ['NOT(-1)', 0],
  ];
  const scene = bind(examples.map(([formula], index) => block('example_' + index, '=' + formula)));
  assert.deepEqual(values(scene).map(item => item.value), examples.map(([, expected]) => expected));
  scene.push(block('loop', '=IFERROR(loop,0)'));
  bind(scene);
  assert.equal(result(scene, scene.at(-1)).error, 'cycle');
});

test('inline formulas preserve surrounding styles and formats through rename, copy, and native restore', () => {
  const price = block('price', '12'), quantity = block('quantity', '25');
  const source = { text: 'Total [=SUM(price * quantity)] and [=3%]', textSpans: [{ start: 0, end: 5, bold: true }] };
  const formats = [
    { start: 6, end: 8, format: { style: 'USD' } },
    { start: source.text.lastIndexOf('[='), end: source.text.lastIndexOf('[=') + 2, format: { style: 'percent', decimals: 1 } },
  ];
  const label = createElement('text', 0, 0);
  const elements = [price, quantity, label];
  label.formulaText = bindFormulaText(source, elements, [], formats);
  Object.assign(label, renderFormulaText(label.formulaText, pageFormulaResults(elements)));
  assert.equal(label.text, 'Total $300.00 and 3.0%');
  assert.deepEqual(label.textSpans, source.textSpans);

  price.numberBlock.name = 'unit_price';
  const updated = editFormulaText(label.formulaText, elements);
  assert.equal(updated.source.text, 'Total [=SUM(unit_price * quantity)] and [=3%]');
  assert.equal(updated.formats[1].start, updated.source.text.lastIndexOf('[='));
  assert.deepEqual(renderFormulaText(updated, pageFormulaResults(elements)), { text: label.text, textSpans: label.textSpans });

  const copies = copyElements(elements, { x: 20, y: 20 }, [], { destination: elements, samePage: true });
  assert.deepEqual(copies[2].formulaText.references.map(ref => ref.targetId), [copies[0].id, copies[1].id]);
  const [restoredPrice, restoredQuantity, restoredLabel] = importScene(exportScene(copies), true).elements;
  restoredQuantity.numberBlock.input = '30';
  assert.equal(renderFormulaText(restoredLabel.formulaText, pageFormulaResults([restoredPrice, restoredQuantity])).text, 'Total $360.00 and 3.0%');
  assert.deepEqual(flattenNumberBlocks([label], createCanvas(1, 1).getContext('2d')).map(({ text, formulaText }) => [text, formulaText]), [[label.text, undefined]]);

  const [isolated] = copyElements([label], { x: 0, y: 0 });
  assert.equal(renderFormulaText(isolated.formulaText, new Map()).text, 'Total Missing reference and 3.0%');
});

test('saved formula-only labels supply full-precision numbers and take part in cycle detection', () => {
  const a1 = block('A1', ''), a2 = block('A2', '=A1*3');
  a1.numberBlock.inline = true;
  const label = { ...createElement('text', 0, 0), text: '36', containerId: a1.id };
  const elements = [a1, label, a2];
  a2.numberBlock.references = bindFormula(a2.numberBlock.input, elements);
  label.formulaText = bindFormulaText({ text: ' [=1*4*9] ' }, elements, [], [{ start: 1, end: 3, format: { style: 'USD' } }]);

  const restored = importScene(exportScene(elements), true).elements;
  const [restoredA1, restoredLabel, restoredA2] = restored;
  assert.equal(restoredA1.numberBlock.input, '');
  assert.equal(result(restored, restoredA1).value, 36);
  assert.equal(result(restored, restoredA2).value, 108);
  assert.equal(renderFormulaText(restoredLabel.formulaText, pageFormulaResults(restored)).text, ' $36.00 ');

  restoredLabel.formulaText = bindFormulaText({ text: '[=1/3]' }, restored, [], [{ start: 0, end: 2, format: { style: 'number', decimals: 2 } }]);
  assert.equal(renderFormulaText(restoredLabel.formulaText, pageFormulaResults(restored)).text, '0.33');
  assert.equal(result(restored, restoredA2).value, 1);
  for (const text of ['Total [=36] USD', '[=36] [=3]']) {
    restoredLabel.formulaText = bindFormulaText({ text }, restored, [], []);
    assert.deepEqual(result(restored, restoredA2), { error: 'empty', reference: 'A1' });
  }
  restoredLabel.formulaText = bindFormulaText({ text: '[=A2/3]' }, restored, [], []);
  const cycle = pageFormulaResults(restored);
  assert.equal(cycle.get(a1.id).error, 'cycle');
  assert.equal(cycle.get(a2.id).error, 'cycle');
  assert.equal(renderFormulaText(restoredLabel.formulaText, cycle, cycle.get(a1.id)).text, 'Circular reference');
});

test('malformed formulas, unavailable inputs, division by zero, overflow, and all cycle members have distinct results', () => {
  const scene = bind([
    block('a', '=b+c'), block('b', '=a'), block('c', '=b'), block('d', '=a+1'), block('e', '=e'),
    block('f', '=1/0'), block('g', '=SUM()'), block('h', '=missing'), block('i', '=1e308*2'),
    block('j', '=1+2'), block('k', '=SUM(1,)'), block('l', '=A1:A2'), block('m', '=unknown(1)'),
  ]);
  assert.deepEqual(values(scene).map(value => value.error ?? value.value), [
    'cycle', 'cycle', 'cycle', 'dependency', 'cycle', 'division', 'syntax', 'missing', 'range', 3, 'syntax', 'syntax', 'syntax',
  ]);
  scene[1].numberBlock.input = '2'; scene[1].numberBlock.references = [];
  assert.deepEqual(values(scene).slice(0, 4).map(value => value.value), [4, 2, 2, 5]);
});

test('long dependency chains evaluate without consuming the JavaScript call stack', () => {
  const scene = Array.from({ length: 3500 }, (_, index) => block('A' + (index + 1), index ? '=A' + index + '+1' : '1'));
  for (let i = 1; i < scene.length; i++) {
    scene[i].numberBlock.references = [{ start: 1, end: scene[i].numberBlock.input.indexOf('+'), targetId: scene[i - 1].id }];
  }
  assert.deepEqual(result(scene, scene.at(-1)), { value: scene.length });
});

test('renaming preserves IDs and early references survive changes to another part of the formula', () => {
  const [old, total] = bind([block('A1', '30'), block('A2', '=A1+20')]);
  old.numberBlock.name = 'baseline';
  assert.deepEqual(result([old, total], total), { value: 50 });
  const edit = editFormula(total.numberBlock.input, total.numberBlock.references, [old, total]);
  assert.equal(edit.input, '=baseline+20');
  assert.equal(edit.references[0].targetId, old.id);
  const replacement = block('A1', '10'), updated = '=A1+25', change = changedFormulaText(total.numberBlock.input, updated);
  const retained = replaceFormulaText(total.numberBlock.references, change.start, change.end, change.inserted);
  total.numberBlock.input = updated;
  total.numberBlock.references = bindFormula(updated, [replacement, total], retained);
  assert.deepEqual(result([replacement, total], total), { error: 'missing', reference: 'A1' });
  assert.deepEqual(result([old, replacement, total], total), { value: 55 });
});

test('formulas that grow during a rename keep their full text and bindings on restore', () => {
  const [source, total] = bind([block('A1', '20'), block('total', '=A1+'.padEnd(FORMULA_LIMIT - 1) + '5')]);
  source.numberBlock.name = 'forecast_input';
  Object.assign(total.numberBlock, editFormula(total.numberBlock.input, total.numberBlock.references, [source, total]));
  assert.ok(total.numberBlock.input.length > FORMULA_LIMIT);
  assert.deepEqual(result([source, total], total), { value: 25 });

  const store = createStore();
  store.change(s => { s.elements = [source, total]; });
  const restored = createStore();
  assert.equal(loadStorage(restored, { getItem: () => JSON.stringify(storedScene(store.state)) }), '');
  const archive = readProject(JSON.parse(JSON.stringify(projectData(store.state))));
  const clipboard = importScene(JSON.parse(JSON.stringify({ elements: [source, total] })), true);
  for (const elements of [restored.state.elements, archive.project.pages[0].elements, clipboard.elements]) {
    assert.deepEqual(elements[1].numberBlock, { ...total.numberBlock, inline: true });
    assert.deepEqual(result(elements, total), { value: 25 });
  }
});

test('copy remaps internal references and applies page-local naming and external-reference rules', () => {
  const [source, external, formula] = bind([block('A1', '30'), block('A2', '20'), block('total', '=A1+A2')]);
  const original = [source, external, formula], occupied = block('a1', '100');
  const [a, total] = copyElements([source, formula], { x: 10, y: 5 }, [], { destination: original, samePage: true });
  assert.equal(a.numberBlock.name, 'A1_2');
  assert.equal(total.numberBlock.name, 'total_2');
  assert.deepEqual(total.numberBlock.references.map(ref => ref.targetId), [a.id, external.id]);
  assert.deepEqual(result([...original, a, total], total), { value: 50 });
  a.numberBlock.input = '40';
  assert.deepEqual(result([...original, a, total], total), { value: 60 });
  assert.deepEqual(result([...original, a, total], formula), { value: 50 });
  const [copy, cross] = copyElements([source, formula], { x: 0, y: 0 }, [], { destination: [occupied], samePage: false });
  assert.deepEqual(cross.numberBlock.references.map(ref => ref.targetId), [copy.id, null]);
  assert.deepEqual(result([occupied, copy, cross], cross), { error: 'missing', reference: 'A2' });
  const full = copyElements(original, { x: 0, y: 0 });
  assert.deepEqual(result(full, full.at(-1)), { value: 50 });
  assert.equal(assignFormulaName('', new Set(['a1', 'a3'])), 'A2');
  assert.equal(assignFormulaName('Signup rate', new Set(['signup_rate'])), 'signup_rate_2');
});

test('copies continue numbered formula names and reserve each suffix across the selection', () => {
  const base = block('rate', '10'), numbered = block('Rate_2', '20');
  const destination = [base, numbered, block('RATE_3', '30')];
  const copies = copyElements([base, numbered], { x: 0, y: 0 }, [], { destination, samePage: true });
  assert.deepEqual(copies.map(copy => copy.numberBlock.name), ['rate_4', 'Rate_5']);
  assert.deepEqual(copies.map(copy => copy.numberBlock.input), ['10', '20']);

  const long = block('a'.repeat(NAME_LIMIT - 2) + '_9', '9');
  const next = copyElements([long], { x: 0, y: 0 }, [], { destination: [long], samePage: true })[0];
  assert.equal(next.numberBlock.name, 'a'.repeat(NAME_LIMIT - 3) + '_10');
});

test('undo, redo, autosave and the native file preserve bindings, while isolated static export shows the page result', () => {
  const [a, b] = bind([block('A1', '30'), block('A2', '=A1+20')]);
  const store = createStore();
  store.change(s => { s.elements = [a, b]; s.projectId = 'example-project'; });
  store.resetHistory();
  store.change(s => { s.elements[0].numberBlock.input = '40'; }); store.commit();
  const value = () => result(store.state.elements, b);
  assert.deepEqual(value(), { value: 60 });
  store.travel('undo'); assert.deepEqual(value(), { value: 50 });
  store.travel('redo'); assert.deepEqual(value(), { value: 60 });
  const restored = createStore();
  assert.equal(loadStorage(restored, { getItem: () => JSON.stringify(storedScene(store.state)) }), '');
  assert.equal(restored.state.projectId, 'example-project');
  assert.deepEqual(result(restored.state.elements, b), { value: 60 });
  const archive = readProject(JSON.parse(JSON.stringify(projectData(store.state))));
  assert.deepEqual(result(archive.project.pages[0].elements, b), { value: 60 });
  const ctx = createCanvas(400, 200).getContext('2d');
  const app = createApp({ storageEntries: { 'sketchify.scene.v1': JSON.stringify(storedScene(store.state)) } });
  const drawn = app.scene();
  const elements = flattenNumberBlocks(drawn.filter(element => element.id === b.id || element.containerId === b.id), ctx, true);
  const staticScene = importScene(exportScene(elements)).elements;
  assert.deepEqual(staticScene.map(element => element.type), ['rectangle', 'text', 'text']);
  assert.deepEqual(staticScene.slice(1).map(element => element.text), ['A2', '60']);
  assert.equal(new Set(staticScene.map(element => element.id)).size, 3);
  assert.ok(staticScene.every(element => !element.numberBlock && element.groupIds[0] === staticScene[0].groupIds[0]));
});

test('editable export preserves the visibility and locking of all parts of a static formula rectangle', async () => {
  const hidden = block('hidden_input', '15');
  const visible = block('visible_input', '25');
  const store = createStore();
  store.change(s => {
    s.elements = [hidden, visible];
    s.layers = { ['e:' + hidden.id]: { hidden: true, locked: true } };
  });
  const app = createApp({ storageEntries: { 'sketchify.scene.v1': JSON.stringify(storedScene(store.state)) } });
  app.click(app.get('menu-button'));
  app.click(app.document.querySelector('[data-action="export"]'));
  app.click(app.document.querySelector('[data-export="json"]'));
  const exported = JSON.parse(await app.downloads.at(-1).text());
  const hiddenParts = exported.elements.filter(part => part.groupIds[0] === exported.elements[0].groupIds[0]);
  assert.equal(hiddenParts.length, 3);
  assert.ok(hiddenParts.every(part => part.groupIds[0] === hiddenParts[0].groupIds[0]));
  assert.deepEqual(exported.appState.sketchifyLayers['g:' + hiddenParts[0].groupIds[0]], { hidden: true, locked: true });
  assert.ok(exported.elements.some(part => part.text === '25'));
});

test('legacy number blocks restore as rectangles with bound text, original IDs, and intact arrows', () => {
  const [source, resultBlock] = bind([block('a1', '30'), block('total', '=a1*2')]);
  const old = [source, resultBlock].map((element, index) => ({
    ...element, type: 'numberblock', numberBlock: { ...element.numberBlock, label: index ? 'Total' : 'Customers' },
  }));
  const arrow = { id: 'arrow', type: 'arrow', x: 10, y: 20, points: [[0, 0], [100, 0]], endBinding: { elementId: source.id, fixedPoint: [1, .5] } };
  const { elements, skipped } = importScene({ elements: [...old, arrow] }, true);
  assert.equal(skipped, 0);
  assert.deepEqual(elements.map(element => element.type), ['rectangle', 'rectangle', 'arrow', 'text', 'text', 'text', 'text']);
  assert.equal(elements[0].id, source.id);
  assert.equal(elements[1].id, resultBlock.id);
  assert.equal(elements[2].endBinding.elementId, source.id);
  assert.equal(elements[3].text, 'Customers');
  assert.equal(elements[3].containerId, null);
  const inline = elements.find(element => element.containerId === resultBlock.id);
  assert.equal(inline.text, '=a1*2');
  assert.deepEqual(result(elements, resultBlock), { value: 60 });
  assert.deepEqual(importScene({ elements }, true).elements.map(element => element.id), elements.map(element => element.id));
});

test('a saved rectangle with a separate value preserves its existing caption and reference ID', () => {
  const [source, total] = bind([block('numberofcustomer', '8'), block('total', '=numberofcustomer*2')]);
  const caption = { ...source, id: 'original-caption', type: 'text', text: 'Customers', containerId: source.id, width: 85, height: 24,
    numberBlock: undefined, textSpans: [{ start: 0, end: 9, bold: true }] };
  source.boundElements = [{ id: caption.id, type: 'text' }];
  const legacyEmpty = block('old_empty', '');
  legacyEmpty.type = 'numberblock';
  legacyEmpty.numberBlock.label = 'Draft';
  const { elements } = importScene({ elements: [source, caption, total, legacyEmpty] }, true);
  const restored = elements.find(element => element.id === source.id);
  const body = elements.find(element => element.containerId === restored.id);
  const annotation = elements.find(element => element.id === caption.id);
  assert.deepEqual(restored.boundElements, [{ id: body.id, type: 'text' }]);
  assert.equal(body.text, '8');
  assert.equal(annotation.containerId, null);
  assert.equal(annotation.text, 'Customers');
  assert.deepEqual(annotation.textSpans, caption.textSpans);
  assert.equal(elements.find(element => element.containerId === legacyEmpty.id).text, 'Draft');
  assert.deepEqual(result(elements, total), { value: 16 });
  assert.deepEqual(importScene({ elements }, true).elements, elements);
});
