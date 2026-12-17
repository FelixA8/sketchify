import type { Project } from '../whiteboard/project';

export type Drawing = {
  id: string;
  project: Project;
  created: number;
  updated: number;
  pinned: boolean;
  collection: string | null;
  trashed: boolean;
};
export type Collection = { id: string; name: string };
type DrawingPatch = Partial<Pick<Drawing, 'project' | 'pinned' | 'collection' | 'trashed'>> & { name?: string };

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

let connection: Promise<IDBDatabase> | undefined;
function openLibrary() {
  if (!connection) {
    const request = indexedDB.open('sketchify.library', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('drawings', { keyPath: 'id' }).createIndex('collection', 'collection');
      db.createObjectStore('collections', { keyPath: 'id' });
    };
    connection = result(request).then(db => {
      db.onversionchange = () => { db.close(); connection = undefined; };
      db.onclose = () => { connection = undefined; };
      return db;
    }, error => {
      connection = undefined;
      throw error;
    });
  }
  return connection;
}

// Keep reads and dependent writes in one transaction, including across tabs.
// An individual request can succeed before the transaction fails at commit.
async function transaction<T>(mode: IDBTransactionMode, run: (drawings: IDBObjectStore, collections: IDBObjectStore) => Promise<T>) {
  const db = await openLibrary();
  const tx = db.transaction(['drawings', 'collections'], mode);
  const committed = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('The library transaction was interrupted.'));
  });
  try {
    const [value] = await Promise.all([run(tx.objectStore('drawings'), tx.objectStore('collections')), committed]);
    return value;
  } catch (error) {
    try { tx.abort(); } catch { /* Already aborted by IndexedDB. */ }
    throw error;
  }
}

export async function listLibrary(): Promise<{ drawings: Drawing[]; collections: Collection[] }> {
  return transaction('readonly', async (drawings, collections) => {
    const [projects, folders] = await Promise.all([result(drawings.getAll()), result(collections.getAll())]);
    return { drawings: projects, collections: folders };
  });
}

export async function getDrawing(id: string): Promise<Drawing | undefined> {
  return transaction('readonly', drawings => result(drawings.get(id)));
}

function newDrawing(project: Project, collection: string | null, id: string = crypto.randomUUID()): Drawing {
  const now = Date.now();
  return { id, project, created: now, updated: now, pinned: false, collection, trashed: false };
}

export async function migrateDrawing(project: Project) {
  return transaction('readwrite', async drawings => {
    const previous: Drawing | undefined = await result(drawings.get('legacy'));
    if (previous && JSON.stringify(previous.project) === JSON.stringify(project)) return previous.id;
    // An old editor tab can save again after migration. Preserve both versions.
    const drawing = newDrawing(project, null, previous ? crypto.randomUUID() : 'legacy');
    drawings.add(drawing);
    return drawing.id;
  });
}

async function requireCollection(collections: IDBObjectStore, id: string) {
  if (!await result(collections.count(id))) throw new Error('This collection no longer exists.');
}

export async function createDrawing(project: Project, collection: string | null = null): Promise<Drawing> {
  return transaction('readwrite', async (drawings, collections) => {
    if (collection !== null) await requireCollection(collections, collection);
    const drawing = newDrawing(project, collection);
    drawings.add(drawing);
    return drawing;
  });
}

export class MissingDrawingError extends Error {}

async function requireDrawing(drawings: IDBObjectStore, id: string): Promise<Drawing> {
  const drawing = await result(drawings.get(id));
  if (!drawing) throw new MissingDrawingError('This drawing no longer exists.');
  return drawing;
}

function cleanName(value: string) {
  const name = value.trim().slice(0, 100);
  if (!name) throw new Error('Enter a name.');
  return name;
}

export async function updateDrawing(id: string, patch: DrawingPatch) {
  await transaction('readwrite', async (drawings, collections) => {
    const drawing = await requireDrawing(drawings, id);
    if (patch.collection !== undefined) {
      if (patch.collection !== null) await requireCollection(collections, patch.collection);
      drawing.collection = patch.collection;
    }
    if (patch.pinned !== undefined) drawing.pinned = patch.pinned;
    if (patch.trashed !== undefined) drawing.trashed = patch.trashed;
    if (patch.project) drawing.project = patch.project;
    if (patch.name !== undefined) drawing.project = { ...drawing.project, name: cleanName(patch.name) };
    if (patch.project || patch.name !== undefined) drawing.updated = Date.now();
    drawings.put(drawing);
  });
}

export async function deleteTrashedDrawing(id: string) {
  await transaction('readwrite', async drawings => {
    const drawing = await requireDrawing(drawings, id);
    if (!drawing.trashed) throw new Error('This project is no longer in Trash.');
    drawings.delete(id);
  });
}

export async function duplicateDrawing(id: string) {
  await transaction('readwrite', async drawings => {
    const { project, collection } = await requireDrawing(drawings, id);
    project.name = project.name.slice(0, 95) + ' copy';
    if (project.projectId) project.projectId = crypto.randomUUID();
    drawings.add(newDrawing(project, collection));
  });
}

export async function saveCollection(name: string, id?: string): Promise<Collection> {
  return transaction('readwrite', async (_, collections) => {
    const collection = { id: id ?? crypto.randomUUID(), name: cleanName(name) };
    if (id !== undefined) await requireCollection(collections, id);
    collections.put(collection);
    return collection;
  });
}

export async function deleteCollection(id: string) {
  await transaction('readwrite', async (drawings, collections) => {
    const members: Drawing[] = await result(drawings.index('collection').getAll(id));
    for (const drawing of members) drawings.put({ ...drawing, collection: null });
    collections.delete(id);
  });
}
