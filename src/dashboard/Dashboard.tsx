'use client';

import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { SelectDropdown } from '../whiteboard/SelectDropdown';
import { Icon } from '../whiteboard/Icon';
import { importDrawing } from './import';
import {
  createDrawing, deleteCollection, deleteTrashedDrawing, duplicateDrawing, listLibrary, saveCollection, updateDrawing,
  type Collection, type Drawing,
} from './library';
import { newProject, prepareLibrary, setLibraryTheme } from './session';
import Preview from './Preview';
import './dashboard.css';

const paths = {
  projects: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  pin: 'm15 3 6 6-2 2-1-1-4 5v4l-9-9h4l5-4-1-1z M9.5 14.5 3 21',
  folder: 'M3 5h7l2 2h9v12H3z',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
  create: 'M5 3h9l5 5v13H5z M14 3v5h5 M9 14h6 M12 11v6',
  import: 'M15 4h5v16h-5 M3 12h13m-5-5 5 5-5 5',
};

function Glyph({ name }: { name: keyof typeof paths }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name]} /></svg>;
}

function openActions(panel: HTMLDivElement, anchor: DOMRect, align: 'left' | 'right') {
  panel.showPopover();
  const { offsetWidth: width, offsetHeight: height } = panel;
  const left = align === 'right' ? anchor.right - width : anchor.left;
  panel.style.left = Math.max(8, Math.min(left, innerWidth - width - 8)) + 'px';
  panel.style.top = (anchor.bottom + height + 8 > innerHeight
    ? Math.max(8, anchor.top - height) : anchor.bottom) + 'px';
  panel.querySelector('button')?.focus();
}

function Actions({ label, children }: { label: string; children: ReactNode }) {
  const popup = useRef<HTMLDivElement>(null);
  return <>
    <button className="db-icon db-more" aria-label={label} aria-haspopup="true" onClick={event => {
      openActions(popup.current!, event.currentTarget.getBoundingClientRect(), 'right');
    }}><Icon name="more" /></button>
    <div className="db-popup" popover="auto" ref={popup} onClick={() => popup.current?.hidePopover()}>
      {children}
    </div>
  </>;
}

type Prompt =
  | { kind: 'New collection' }
  | { kind: 'Rename collection' | 'Delete collection'; collection: Collection }
  | { kind: 'Rename project' | 'Move to collection' | 'Delete project permanently'; drawing: Drawing };

function LibraryDialog({ prompt, collections, cancel, submit }: {
  prompt: Prompt; collections: Collection[]; cancel: () => void; submit: (value: string) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const deleteProject = prompt.kind === 'Delete project permanently';
  const remove = deleteProject || prompt.kind === 'Delete collection', move = prompt.kind === 'Move to collection';
  const name = 'drawing' in prompt ? prompt.drawing.project.name : 'collection' in prompt ? prompt.collection.name : '';
  useEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    panel.querySelector('input')?.select();
    return () => panel.close();
  }, []);
  return <dialog ref={dialog} aria-labelledby="db-title" onCancel={cancel}>
    <form onSubmit={async event => {
      event.preventDefault();
      const value = String(new FormData(event.currentTarget).get('value') ?? '').trim();
      if (!remove && !move && !value) return setError('Enter a name.');
      setSaving(true);
      try { await submit(value); }
      catch (reason) { setError(message(reason)); setSaving(false); }
    }}>
      <h2 id="db-title">{prompt.kind}</h2>
      {deleteProject ? <p>Delete “{name}” from this browser? This can’t be undone.</p>
        : remove ? <p>Delete “{name}”? Its projects will stay in All projects.</p>
        : move ? <label className="field-label">Collection
          <select name="value" defaultValue={prompt.drawing.collection ?? ''}>
            <option value="">No collection</option>
            {collections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
          : <label className="field-label">{prompt.kind === 'Rename project' ? 'Project name' : 'Collection name'}
            <input name="value" defaultValue={name} maxLength={100} required />
          </label>}
      {error && <p role="alert">{error}</p>}
      <div className="db-dialog-actions">
        <button type="button" className="action-button" onClick={cancel}>Cancel</button>
        <button className={'action-button ' + (remove ? 'danger' : 'primary')} disabled={saving}>
          {deleteProject ? 'Delete permanently' : remove ? 'Delete' : move ? 'Move' : prompt.kind === 'New collection' ? 'Create' : 'Save'}
        </button>
      </div>
    </form>
  </dialog>;
}

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Could not access projects in this browser.';
}

function elapsed(timestamp: number, now: number) {
  const minutes = Math.floor((now - timestamp) / 60000);
  if (minutes < 1) return 'Just now';
  const relative = new Intl.RelativeTimeFormat('en');
  if (minutes < 60) return relative.format(-minutes, 'minute');
  if (minutes < 1440) return relative.format(-Math.floor(minutes / 60), 'hour');
  if (minutes < 43200) return relative.format(-Math.floor(minutes / 1440), 'day');
  return new Date(timestamp).toLocaleDateString();
}

const dragType = 'application/x-sketchify-drawing';
const sortOptions = [
  { value: 'updated', label: 'Last edited' },
  { value: 'created', label: 'Last created' },
  { value: 'name', label: 'Name A–Z' },
];
const views = { all: 'All projects', pinned: 'Pinned', trash: 'Trash' };

export default function Dashboard() {
  const [library, setLibrary] = useState<Awaited<ReturnType<typeof listLibrary>>>();
  const [view, setView] = useState('all');
  const [sort, setSort] = useState('updated');
  const [query, setQuery] = useState('');
  const [prompt, setPrompt] = useState<Prompt>();
  const [drawer, setDrawer] = useState(false);
  const [dark, setDark] = useState(false);
  const [now, setNow] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [drop, setDrop] = useState('');
  const files = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const navigation = useRef<HTMLButtonElement>(null);
  const closeNavigation = useRef<HTMLButtonElement>(null);
  const contextPress = useRef<AbortController>(null);

  useEffect(() => {
    if (!drawer) return;
    const trigger = navigation.current;
    if (document.activeElement !== search.current) closeNavigation.current?.focus();
    return () => trigger?.focus();
  }, [drawer]);

  useEffect(() => {
    let disposed = false;
    async function load() {
      try {
        await prepareLibrary();
        const data = await listLibrary();
        if (disposed) return;
        setDark(document.documentElement.classList.contains('dark'));
        setLibrary(data);
        setNow(Date.now());
      } catch (reason) { if (!disposed) setError(message(reason)); }
    }
    function show(event: PageTransitionEvent) { if (event.persisted) void load(); }
    function shortcuts(event: KeyboardEvent) {
      if (document.querySelector('dialog[open], :popover-open')) return;
      if (event.key === 'Escape') setDrawer(false);
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'p') {
        event.preventDefault();
        if (matchMedia('(max-width: 760px)').matches) setDrawer(true);
        requestAnimationFrame(() => search.current?.select());
      }
    }
    const mobile = matchMedia('(max-width: 760px)');
    function close() { setDrawer(false); }
    mobile.addEventListener('change', close);
    window.addEventListener('pageshow', show);
    window.addEventListener('keydown', shortcuts);
    const timer = setInterval(() => setNow(Date.now()), 60000);
    void load();
    return () => {
      disposed = true;
      contextPress.current?.abort();
      clearInterval(timer);
      mobile.removeEventListener('change', close);
      window.removeEventListener('pageshow', show);
      window.removeEventListener('keydown', shortcuts);
    };
  }, []);

  const { drawings = [], collections = [] } = library ?? {};
  const collection = collections.find(c => c.id === view);
  const trash = view === 'trash';
  const title = collection?.name ?? views[view as keyof typeof views] ?? views.all;
  const needle = query.trim().toLowerCase();
  const visible = drawings.filter(d => d.trashed === trash
    && (!collection || d.collection === collection.id)
    && (view !== 'pinned' || d.pinned)
    && d.project.name.toLowerCase().includes(needle))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (sort === 'name'
      ? a.project.name.localeCompare(b.project.name, undefined, { numeric: true })
      : sort === 'created' ? b.created - a.created : b.updated - a.updated));

  function navigate(id: string) {
    setQuery('');
    setView(id);
    setDrawer(false);
  }
  async function refresh() {
    setLibrary(await listLibrary());
  }
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await action(); await refresh(); }
    catch (reason) { setError(message(reason)); }
    finally { setBusy(false); }
  }
  function change(id: string, patch: Parameters<typeof updateDrawing>[1]) {
    void run(() => updateDrawing(id, patch));
  }
  function showProjectActions(event: ReactMouseEvent<HTMLElement>) {
    const panel = event.currentTarget.querySelector<HTMLDivElement>('.db-popup');
    if (!panel || panel.contains(event.target as Node)) return;
    event.preventDefault();
    const anchor = new DOMRect(event.clientX, event.clientY);
    contextPress.current?.abort();
    if (!event.buttons) {
      openActions(panel, anchor, 'left');
      return;
    }
    // Opening during a press can make the popover dismiss on release.
    const press = new AbortController();
    contextPress.current = press;
    const abort = () => press.abort();
    const options = { once: true, signal: press.signal };
    window.addEventListener('mouseup', () => {
      abort();
      if (panel.isConnected) openActions(panel, anchor, 'left');
    }, options);
    window.addEventListener('pointerdown', abort, options);
    window.addEventListener('pointercancel', abort, options);
    window.addEventListener('blur', abort, options);
  }
  async function submit(value: string) {
    if (!prompt) return;
    switch (prompt.kind) {
      case 'New collection': navigate((await saveCollection(value)).id); break;
      case 'Rename collection': await saveCollection(value, prompt.collection.id); break;
      case 'Delete collection':
        await deleteCollection(prompt.collection.id);
        if (view === prompt.collection.id) navigate('all');
        break;
      case 'Delete project permanently': await deleteTrashedDrawing(prompt.drawing.id); break;
      case 'Rename project': await updateDrawing(prompt.drawing.id, { name: value }); break;
      case 'Move to collection': await updateDrawing(prompt.drawing.id, { collection: value || null }); break;
    }
    setPrompt(undefined);
    await refresh();
  }
  async function importFiles(selected: File[]) {
    const failures: string[] = [];
    for (const file of selected) {
      try { await createDrawing(await importDrawing(file), collection?.id); }
      catch (reason) { failures.push(file.name + ' — ' + message(reason)); }
    }
    navigate(collection?.id ?? 'all');
    setError(failures.join(' '));
  }
  function destination(id: string) {
    return {
      'data-drop': drop === id,
      onDragOver(event: React.DragEvent) {
        if (!event.dataTransfer.types.includes(dragType)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setDrop(id);
      },
      onDragLeave() { setDrop(''); },
      onDrop(event: React.DragEvent) {
        const key = event.dataTransfer.getData(dragType);
        setDrop('');
        if (!key || !drawings.some(d => d.id === key)) return;
        event.preventDefault();
        change(key, { collection: id === 'all' ? null : id });
      },
    };
  }
  const disabled = busy || !library;
  return <div className="db" data-drawer={drawer}>
    {drawer && <button aria-label="Dismiss navigation" className="db-shade" onClick={() => setDrawer(false)} />}
    <aside aria-label="Workspace">
      <header><Link prefetch={false} href="/" className="db-brand">Sketchify</Link>
        <button ref={closeNavigation} className="db-icon db-mobile" aria-label="Close navigation" onClick={() => setDrawer(false)}><Icon name="close" /></button>
      </header>
      <label className="db-search"><Glyph name="search" />
        <input ref={search} type="search" aria-label="Quick search" placeholder="Quick search" value={query}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter') setDrawer(false); }} />
        {!query && <kbd>⌘ / Ctrl P</kbd>}
      </label>
      <nav aria-label="Projects">
        {Object.entries(views).map(([id, label]) => <button key={id} aria-current={view === id ? 'page' : undefined}
          onClick={() => navigate(id)} {...(id === 'all' ? destination(id) : {})}>
          {id === 'trash' ? <Icon name="trash" /> : <Glyph name={id === 'all' ? 'projects' : 'pin'} />}{label}
        </button>)}
        <Link prefetch={false} href="/templates"><Icon name="duplicate" />Templates</Link>
        <h2>Collections<button className="db-icon" aria-label="New collection" disabled={disabled}
          onClick={() => setPrompt({ kind: 'New collection' })}><Icon name="plus" /></button></h2>
        {collections.map(c => <div className="db-collection" key={c.id} {...destination(c.id)}>
          <button aria-current={view === c.id ? 'page' : undefined} onClick={() => navigate(c.id)}>
            <Glyph name="folder" /><span>{c.name}</span>
          </button>
          <Actions label={'Collection actions for ' + c.name}>
            <button onClick={() => setPrompt({ kind: 'Rename collection', collection: c })}><Icon name="freedraw" />Rename</button>
            <button className="db-danger" onClick={() => setPrompt({ kind: 'Delete collection', collection: c })}><Icon name="trash" />Delete collection</button>
          </Actions>
        </div>)}
      </nav>
      <footer>
        <Link prefetch={false} href="/docs"><Icon name="book" />Documentation</Link>
        <button className="db-icon" aria-label={'Switch to ' + (dark ? 'light' : 'dark') + ' mode'} onClick={() => {
          try { setLibraryTheme(dark ? 'light' : 'dark'); setDark(!dark); }
          catch (reason) { setError(message(reason)); }
        }}><Icon name={dark ? 'sun' : 'moon'} /></button>
      </footer>
    </aside>
    <main inert={drawer}>
      <header>
        <button ref={navigation} className="db-icon db-mobile" aria-label="Open navigation" onClick={() => setDrawer(true)}><Icon name="menu" /></button>
        <h1>{title}</h1>
        <SelectDropdown label="Sort projects" value={sort} options={sortOptions} onChange={setSort} />
        <p>{trash ? 'Restore projects to their collections or delete them permanently.' : collection
          ? 'Drag projects onto a collection to move them.' : 'Projects are stored in this browser. Save a file for backup.'}</p>
      </header>
      {!trash && <div className="db-quick">
        <input ref={files} type="file" hidden multiple accept=".sketchify,.excalidraw,.json" onChange={event => {
          const selected = Array.from(event.target.files ?? []);
          event.target.value = '';
          if (selected.length) void run(() => importFiles(selected));
        }} />
        <button disabled={disabled} onClick={() => files.current?.click()}><span><Glyph name="import" /></span>Import projects<Icon name="plus" /></button>
        <button disabled={disabled} onClick={() => run(async () => {
          const drawing = await createDrawing(newProject(), collection?.id);
          window.location.assign(new URL('/editor?id=' + encodeURIComponent(drawing.id), location.origin));
        })}><span><Glyph name="create" /></span>Create project<Icon name="plus" /></button>
      </div>}
      {error && <p role="alert">{error}</p>}
      {needle && <button className="db-clear" onClick={() => setQuery('')}>Clear search “{query}”<Icon name="close" /></button>}
      <div className="db-grid">
        {visible.map(d => {
          const name = d.project.name;
          const group = collections.find(c => c.id === d.collection);
          const preview = <><div className="db-preview"><Preview project={d.project} />
            <time dateTime={new Date(d.updated).toISOString()} title={new Date(d.updated).toLocaleString()}>{elapsed(d.updated, now)}</time>
          </div><strong title={name}>{name}</strong>
          <small>{group?.name ?? (d.project.pages.length === 1 ? '1 page' : d.project.pages.length + ' pages')}</small></>;
          return <article key={d.id} onContextMenu={trash ? undefined : showProjectActions}>
            {trash ? <>
              {preview}
              <div className="db-trash-actions">
                <button aria-label={'Restore ' + name} onClick={() => change(d.id, { trashed: false })}>
                  <Icon name="undo" />Restore
                </button>
                <button className="db-danger" aria-label={'Delete ' + name + ' permanently'}
                  onClick={() => setPrompt({ kind: 'Delete project permanently', drawing: d })}>
                  <Icon name="trash" />Delete forever
                </button>
              </div>
            </>
              : <>
                <a href={'/editor?id=' + encodeURIComponent(d.id)} aria-label={'Open ' + name} draggable
                  onDragStart={event => {
                    event.dataTransfer.setData(dragType, d.id);
                    event.dataTransfer.effectAllowed = 'move';
                  }} onDragEnd={() => setDrop('')}>{preview}</a>
                <button className="db-icon db-pin" aria-label={(d.pinned ? 'Unpin ' : 'Pin ') + name} aria-pressed={d.pinned}
                  onClick={() => change(d.id, { pinned: !d.pinned })}><Glyph name="pin" /></button>
                <Actions label={'Project actions for ' + name}>
                  <button onClick={() => setPrompt({ kind: 'Rename project', drawing: d })}><Icon name="freedraw" />Rename</button>
                  <button onClick={() => run(() => duplicateDrawing(d.id))}><Icon name="duplicate" />Duplicate</button>
                  <button onClick={() => setPrompt({ kind: 'Move to collection', drawing: d })}><Glyph name="folder" />Move to…</button>
                  <button className="db-danger" onClick={() => change(d.id, { trashed: true })}><Icon name="trash" />Move to trash</button>
                </Actions>
              </>}
          </article>;
        })}
      </div>
      {library && !visible.length && <p className="db-empty">{needle ? 'No matching projects.' : trash ? 'Trash is empty.'
        : view === 'pinned' ? 'Pin a project to find it here.' : collection ? 'This collection is empty.' : 'Create or import your first project above.'}</p>}
    </main>
    {prompt && <LibraryDialog prompt={prompt} collections={collections} cancel={() => setPrompt(undefined)} submit={submit} />}
  </div>;
}
