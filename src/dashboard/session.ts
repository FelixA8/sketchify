import { applyAppearance } from '../appearance';
import { uid } from '../scene';
import { loadStorage, SCENE_KEY, type storedScene } from '../whiteboard/persistence';
import { projectData, type Project } from '../whiteboard/project';
import { createStore, initialState } from '../whiteboard/store';
import { getDrawing, migrateDrawing, MissingDrawingError, updateDrawing } from './library';

const pendingPrefix = 'sketchify.pending.';
type Scene = ReturnType<typeof storedScene>;

export function newProject(): Project {
  return { ...projectData(initialState()), projectId: uid() };
}

export function setLibraryTheme(theme: 'dark' | 'light') {
  const saved = JSON.parse(localStorage.getItem(SCENE_KEY) || '{}');
  saved.local = { ...saved.local, theme };
  localStorage.setItem(SCENE_KEY, JSON.stringify(saved));
  applyAppearance(theme, '#ffffff');
}

// A tab can close before the IndexedDB transaction commits. Replay its last
// synchronous checkpoint before reading the library or opening that project.
async function recover(key: string) {
  const value = localStorage.getItem(key);
  if (!value) return;
  try {
    await updateDrawing(key.slice(pendingPrefix.length), { project: JSON.parse(value) });
  } catch (error) {
    // An editor left open after permanent deletion can leave a stale checkpoint.
    if (!(error instanceof MissingDrawingError)) throw error;
  }
  if (localStorage.getItem(key) === value) localStorage.removeItem(key);
}

export async function prepareLibrary() {
  const original = localStorage.getItem(SCENE_KEY);
  const saved = JSON.parse(original || '{}');
  if (saved.project || saved.elements) {
    const store = createStore();
    const error = loadStorage(store, localStorage);
    if (error) throw new Error(error);
    const libraryId = await migrateDrawing(projectData(store.state));
    if (localStorage.getItem(SCENE_KEY) === original) {
      localStorage.setItem(SCENE_KEY, JSON.stringify({ libraryId, local: saved.local }));
    }
  }
  await Promise.all(Object.keys(localStorage).filter(key => key.startsWith(pendingPrefix)).map(recover));
}

export function requestedDrawing() {
  const id = new URL(window.location.href).searchParams.get('id');
  if (id) return id;
  try { return JSON.parse(localStorage.getItem(SCENE_KEY) || '{}').libraryId as string | undefined; }
  catch { return undefined; }
}

export async function openDrawing(id: string) {
  await prepareLibrary();
  const drawing = await getDrawing(id);
  if (!drawing || drawing.trashed) throw new Error('Project unavailable. Check Trash or open a project saved in this browser.');
  const { project } = drawing;
  const url = new URL(window.location.href);
  if (!url.searchParams.has('id')) {
    url.searchParams.set('id', id);
    window.history.replaceState(window.history.state, '', url);
  }
  const local = JSON.parse(localStorage.getItem(SCENE_KEY) || '{}').local;
  const page = project.pages.find(item => item.id === project.activePageId)!;
  const initial = JSON.stringify({ project, elements: [], local: {
    ...local, name: project.name, pan: page.pan, zoom: page.zoom, background: page.background,
  } });
  let previous = JSON.stringify(project);
  let writing = Promise.resolve();
  const key = pendingPrefix + id;
  return {
    id,
    getItem: () => initial,
    save(scene: Scene) {
      const value = JSON.stringify(scene.project);
      localStorage.setItem(SCENE_KEY, JSON.stringify({ libraryId: id, local: scene.local }));
      if (value === previous) return writing;
      previous = value;
      let checkpoint: string | null = value;
      try { localStorage.setItem(key, value); }
      catch { checkpoint = localStorage.getItem(key); }
      writing = updateDrawing(id, { project: JSON.parse(value) }).then(() => {
        if (checkpoint && localStorage.getItem(key) === checkpoint) localStorage.removeItem(key);
      }).catch(error => {
        if (previous === value) previous = '';
        throw error;
      });
      return writing;
    },
  };
}

export type DrawingSession = Awaited<ReturnType<typeof openDrawing>>;
