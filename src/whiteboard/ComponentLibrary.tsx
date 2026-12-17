import { useEffect, useRef, useState } from 'react';
import { listComponents, removeComponent, saveComponent, type SavedComponent } from '../dashboard/library';
import { ScenePreview } from '../dashboard/Preview';
import { SelectDropdown } from '../components/SelectDropdown';
import { uid } from '../scene';
import { useBoard } from './context';
import { Icon } from './Icon';

const scopeOptions = [
  { value: 'project', label: 'This project' },
  { value: 'global', label: 'Global (all projects in this browser)' },
];

export function ComponentLibrary() {
  const { state: s, run } = useBoard();
  const [localId] = useState(() => s.projectId ?? uid());
  const owner = s.drawingId ? 'drawing:' + s.drawingId : 'local:' + localId;
  const [items, setItems] = useState<SavedComponent[] | null>(null);
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [scope, setScope] = useState('project');
  const [name, setName] = useState('');
  const [removing, setRemoving] = useState<SavedComponent | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    listComponents(owner).then(data => {
      if (active) setItems(data);
    }).catch(() => { if (active) setError('Could not open the library. Check browser storage permissions.'); });
    return () => { active = false; };
  }, [owner]);
  useEffect(() => { input.current?.focus(); }, [adding, removing]);

  function browse() {
    setRemoving(null); setAdding(false); setScope('project'); setError(''); setName('');
  }
  async function change(item: SavedComponent, remove: boolean) {
    if (!items || busy) return;
    setBusy(true);
    try {
      if (remove) {
        await removeComponent(item.id);
        setItems(items.filter(entry => entry.id !== item.id));
      } else {
        await saveComponent(item);
        setItems([item, ...items]); setQuery('');
      }
      browse();
    } catch { setError('Could not update the library. Check available browser storage and try again.'); }
    finally { setBusy(false); }
  }
  function insert(item: SavedComponent) {
    run(a => {
      a.closeDialog();
      a.insert(item.elements, undefined, item.origin);
    });
  }
  const matches = items?.filter(item => item.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="component-library">
    {error && <p role="alert">{error}</p>}
    {removing ? <>
      <p>Remove “{removing.name}” from {removing.owner === 'global' ? 'the global library' : 'this project’s library'}? Copies on the canvas will stay.</p>
      <div className="dialog-actions">
        <button className="action-button" disabled={busy} onClick={browse}>Cancel</button>
        <button className="action-button danger" disabled={busy} onClick={() => void change(removing, true)}>Remove</button>
      </div>
    </> : adding ? <form onSubmit={event => {
      event.preventDefault();
      const global = scope === 'global';
      if (!name.trim() || busy) return;
      run(a => {
        if (!global && !s.drawingId && !a.state.projectId) {
          a.state.projectId = localId;
          a.persistence.schedule();
        }
        const payload = a.objects.selectionPayload();
        void change({ ...payload, id: uid(), name: name.trim(), owner: global ? 'global' : owner,
          background: s.background, created: Date.now() }, false);
      });
    }}>
      <label className="field-label">Component name
        <input ref={input} value={name} onChange={event => setName(event.target.value)} maxLength={100} required autoComplete="off" />
      </label>
      <div className="field-label">
        <label htmlFor="component-scope">Save to</label>
        <SelectDropdown id="component-scope" label="Save to" value={scope} options={scopeOptions} onChange={setScope} disabled={busy} />
      </div>
      <div className="dialog-actions">
        <button type="button" className="action-button" disabled={busy} onClick={browse}>Cancel</button>
        <button className="action-button primary" disabled={busy || !name.trim()}>Save component</button>
      </div>
    </form> : <>
      <div className="component-tools">
        <label className="field-label"><input ref={input} type="search" placeholder="Search components" aria-label="Search components"
          value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && matches?.length) insert(matches[0]);
          }} /></label>
        {!!s.selected.size && <button className="action-button primary" disabled={!items} onClick={() => setAdding(true)}>Save selection</button>}
      </div>
      <p>{!items ? error ? '' : 'Loading…' : !matches?.length && items.length ? 'No matching components.' :
        !s.selected.size ? 'Select objects on the canvas to save them here.' : !items.length ? 'Save your selection to reuse it in this project or across projects.' : 'Choose a component to insert an editable copy.'}</p>
      <div className="component-grid">
        {matches?.map(item => <div key={item.id}>
          <button className="component-insert" aria-label={'Insert ' + item.name} onClick={() => insert(item)}>
            <span><ScenePreview page={{ background: item.background, elements: item.elements, layers: {} }} /></span>
            <strong title={item.name}>{item.name}</strong>
            <small>{item.owner === 'global' ? 'Global' : 'This project'}</small>
          </button>
          <button className="icon-button" aria-label={'Remove ' + item.name} onClick={() => setRemoving(item)}><Icon name="trash" /></button>
        </div>)}
      </div>
    </>}
  </div>;
}
