import test from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATES, findTemplate } from '../src/templates.ts';
import { isNumberBlock, pageFormulaResults } from '../src/formulas.ts';
import { createElement } from '../src/scene.ts';
import { createApp } from './helpers/app.mjs';

const KEY = 'sketchify.scene.v1';
const url = id => `http://localhost/app?template=${id}`;
const saved = app => { app.scene(); return app.window.localStorage.getItem(KEY); };
const project = app => JSON.parse(saved(app)).project;
const reopen = (app, id) => createApp({ storageEntries: { [KEY]: saved(app) }, ...(id ? { url: url(id) } : {}) });
const blocks = elements => Object.fromEntries(elements.filter(isNumberBlock).map(block => [block.numberBlock.name, block]));
const result = (elements, name) => pageFormulaResults(elements).get(blocks(elements)[name].id);

test('every template builds a fresh copy whose references stay inside it', () => {
  assert.deepEqual(TEMPLATES.map(template => template.id), ['monthly-budget', 'daily-calories', 'weekly-sprint', 'project-roadmap']);
  assert.equal(findTemplate('unknown'), undefined);
  for (const template of TEMPLATES) {
    const first = template.create(), second = template.create();
    const ids = new Set(first.map(element => element.id));
    assert.equal(ids.size, first.length);
    assert.ok(second.every(element => !ids.has(element.id)), template.id);
    for (const element of first) {
      if (element.containerId) assert.ok(ids.has(element.containerId));
      for (const reference of element.numberBlock?.references ?? []) assert.ok(ids.has(reference.targetId), template.id);
      assert.equal(element.frameId, undefined);
    }
  }
});

test('budget and calorie totals calculate from their inputs', () => {
  assert.deepEqual(result(findTemplate('monthly-budget').create(), 'left_to_budget'), { value: 1140 });
  const calories = findTemplate('daily-calories').create();
  assert.deepEqual(result(calories, 'daily_total'), { value: 0 });
  blocks(calories).lunch.numberBlock.input = '650';
  assert.deepEqual(result(calories, 'daily_total'), { value: 650 });
});

test('a template is the first page of an empty workspace and refresh does not add another', () => {
  const app = createApp({ url: url('weekly-sprint') });
  assert.deepEqual(project(app).pages.map(page => page.name), ['Weekly Sprint']);
  assert.equal(app.window.location.search, '');
  assert.equal(app.get('toast').textContent, '');
  const reload = reopen(app);
  assert.deepEqual(project(reload).pages, project(app).pages);
});

test('existing pages are preserved and each open adds its own copy', () => {
  const original = { ...createElement('rectangle', 10, 10), id: 'mine', width: 100, height: 80 };
  const before = project(createApp({ savedElements: [original] }));
  const first = createApp({ savedElements: [original], url: url('monthly-budget') });
  assert.deepEqual(project(first).pages[0].elements, before.pages[0].elements);
  assert.equal(project(first).activePageId, project(first).pages[1].id);
  assert.match(first.get('toast').textContent, /Added as a new page/);
  const second = reopen(first, 'monthly-budget');
  const pages = project(second).pages;
  assert.deepEqual(pages.map(page => page.name), ['Page 1', 'Visual Monthly Budget', 'Visual Monthly Budget 2']);
  assert.deepEqual(pages[1], project(first).pages[1]);
  const ids = new Set(pages[2].elements.map(element => element.id));
  for (const block of pages[2].elements.filter(isNumberBlock)) {
    for (const reference of block.numberBlock.references) assert.ok(ids.has(reference.targetId));
  }
});

test('unreadable saved data is left untouched', () => {
  const app = createApp({ storageEntries: { [KEY]: '{broken' }, url: url('monthly-budget') });
  assert.equal(app.window.localStorage.getItem(KEY), '{broken');
  assert.equal(app.window.location.search, '?template=monthly-budget');
});

test('a copy that cannot be saved keeps the template request', () => {
  const app = createApp({ storageError: true, url: url('daily-calories') });
  assert.equal(app.window.location.search, '?template=daily-calories');
});

test('an unknown template changes nothing', () => {
  const app = createApp({ url: url('nope') });
  assert.deepEqual(project(app).pages.map(page => page.name), ['Page 1']);
});
