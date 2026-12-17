import { importScene, sceneBounds, uid } from '../scene';
import { visibleElements } from '../whiteboard/layers';
import { blankPage, readProject, type Project } from '../whiteboard/project';

function readDrawing(data: unknown, filename: string) {
  if (data && typeof data === 'object' && 'type' in data && data.type === 'sketchify') return readProject(data);

  const { elements, appState, skipped } = importScene(data);
  const page = blankPage();
  page.elements = elements;
  if (typeof appState.viewBackgroundColor === 'string' && /^#[\da-f]{6}$/i.test(appState.viewBackgroundColor)) {
    page.background = appState.viewBackgroundColor;
  }
  if (appState.sketchifyLayers) {
    page.layers = readProject({ type: 'sketchify', version: 1, pages: [{ ...page, layers: appState.sketchifyLayers }] }).project.pages[0].layers;
  }
  // External scenes can be drawn far from the origin and have no saved Sketchify view.
  const visible = visibleElements(elements, page.layers);
  if (visible.length && typeof window !== 'undefined') {
    const { x, y, width, height } = sceneBounds(visible);
    const { innerWidth, innerHeight } = window;
    page.zoom = Math.max(.1, Math.min(1.5, (innerWidth - 120) / Math.max(1, width), (innerHeight - 240) / Math.max(1, height)));
    page.pan = { x: innerWidth / 2 - (x + width / 2) * page.zoom, y: innerHeight / 2 - (y + height / 2) * page.zoom };
  }
  const name = filename.replace(/\.(excalidraw|json)$/i, '').trim().slice(0, 100) || 'Untitled';
  const project: Project = { type: 'sketchify', version: 1, name, activePageId: page.id, pages: [page] };
  return { project, skipped };
}

export async function importDrawing(file: File): Promise<Project> {
  if (file.size > 20 * 1024 * 1024) throw new Error('This file is larger than 20 MB. Try a smaller drawing.');
  const content = await file.text();
  let data: unknown;
  try { data = JSON.parse(content); }
  catch { throw new Error('Choose a valid Sketchify or Excalidraw drawing.'); }
  const { project, skipped } = readDrawing(data, file.name);
  if (skipped) throw new Error('This drawing contains unsupported elements. No project was imported.');
  return { ...project, projectId: uid() };
}
