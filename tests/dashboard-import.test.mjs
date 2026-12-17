import test from 'node:test';
import assert from 'node:assert/strict';
import { importDrawing } from '../src/dashboard/import.ts';

test('dashboard imports all Sketchify pages as independent copies', async () => {
  const file = new File([JSON.stringify({
    type: 'sketchify', version: 1, projectId: 'existing', activePageId: 'b', name: 'Plan',
    pages: [{ id: 'a', elements: [] }, { id: 'b', elements: [{ id: 'item', type: 'rectangle' }], zoom: 2 }],
  })], 'backup.sketchify');
  const project = await importDrawing(file);
  assert.equal(project.name, 'Plan');
  assert.equal(project.activePageId, 'b');
  assert.equal(project.pages.length, 2);
  assert.equal(project.pages[1].zoom, 2);
  assert.equal(project.pages[1].elements[0].id, 'item');
  assert.notEqual(project.projectId, 'existing');
  assert.notEqual((await importDrawing(file)).projectId, project.projectId);
});

test('dashboard reads Excalidraw filenames, backgrounds and hidden layers', async () => {
  const file = new File([JSON.stringify({
    elements: [{ type: 'ellipse', id: 'shape' }],
    appState: { viewBackgroundColor: '#ffeeee', sketchifyLayers: { 'e:shape': { hidden: true, extra: 'unused' } } },
  })], 'Design.excalidraw');
  const project = await importDrawing(file);
  assert.equal(project.name, 'Design');
  const [page] = project.pages;
  assert.equal(project.activePageId, page.id);
  assert.equal(page.background, '#ffeeee');
  assert.deepEqual(page.layers, { 'e:shape': { hidden: true } });
});

test('dashboard rejects oversized, malformed and partial imports', async () => {
  await assert.rejects(importDrawing({ size: 20 * 1024 * 1024 + 1 }), /20 MB/);
  await assert.rejects(importDrawing(new File(['{'], 'broken.json')), /valid Sketchify/);
  await assert.rejects(importDrawing(new File(['{"elements":[{"type":"ellipse"},{"type":"invalid"}]}'], 'partial.excalidraw')), /unsupported elements/);
});
