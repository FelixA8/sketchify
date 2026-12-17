import { useLayoutEffect, useRef, useState } from 'react';
import { useBoard } from './context';
import { Icon } from './Icon';
import { projectNameLabel, renamedProject } from './project-name';
import { ComponentLibrary } from './ComponentLibrary';
import { ExportDialog } from './ExportDialog';
import { ShareDialog } from './ShareDialog';
import { NAME_LIMIT, referencesOf } from '../formulas';
import { elementKey, layerModel } from './layers';
import { componentUsesFormulaName, referenceName } from './number-session';

function ComponentNameForm({ id }: { id: string }) {
  const { state: s, run } = useBoard();
  const [error, setError] = useState('');
  const key = elementKey(id), node = layerModel(s.elements, s.layers).nodes.get(key);
  if (!node?.element) return null;
  const formula = componentUsesFormulaName(node.element, s.elements);
  const name = formula ? referenceName(node.element) || s.layers[key]?.name || node.element.name || '' : node.name;
  return <form onSubmit={event => {
    event.preventDefault();
    const field = event.currentTarget.elements.namedItem('component-name') as HTMLInputElement;
    run(a => {
      const error = a.workspace.renameLayer(key, field.value);
      if (error) { setError(error); field.focus(); } else a.closeDialog();
    });
  }}>
    <label className="field-label">Component name<input id="component-name" name="component-name" defaultValue={name}
      maxLength={formula ? NAME_LIMIT : 100} autoComplete="off" autoCapitalize={formula ? 'none' : undefined}
      spellCheck={false} aria-invalid={!!error || undefined} aria-describedby={error ? 'component-name-error' : undefined}
      onChange={() => setError('')} /></label>
    {error && <p id="component-name-error" className="error-message" role="alert">
      <span className="error-message-icon" aria-hidden="true">!</span><span>{error}</span>
    </p>}
    <div className="dialog-actions">
      <button type="button" className="action-button" onClick={() => run(a => a.closeDialog())}>Cancel</button>
      <button type="submit" className="action-button primary">Save name</button>
    </div>
  </form>;
}
const shortcuts = [['Personal component library', '⌘l'], ['Selection / Hand', 'v / h'], ['Rectangle / Diamond / Ellipse', 'r / d / o'], ['Arrow / Line / Draw / Text', 'a / l / p / t'], ['Sticky note / Table / Frame', 'n / b / f'], ['Next / previous table cell', 'Tab / Shift+Tab'], ['Edit cell / New line in cell', 'Enter / Shift+Enter'], ['Eraser', 'e'], ['Add shape with keyboard', 'Choose tool, focus canvas, Enter'], ['Bold / Italic / Underline text', '⌘b / ⌘i / ⌘u'], ['Add or edit text link', '⌘k with text selected or while editing'], ['Open text link', '⌘/Ctrl + click'], ['Finish / Cancel text editing', '⌘Enter / Escape'], ['Keep tool active', 'q'], ['Pan canvas', 'Space + drag'], ['Select multiple', 'Shift + click or drag'], ['Undo / Redo', '⌘z / ⌘⇧z'], ['Duplicate selection', '⌘d or Alt + drag'], ['Copy / Cut / Paste', '⌘c / ⌘x / ⌘v'], ['Save / Open', '⌘s / ⌘o'], ['Fit drawing / Reset zoom', 'Shift + 1 / Shift + 0'], ['Nudge selection', 'Arrow keys'], ['Delete selection', 'Delete / Backspace'], ['Square / Circle / Snap angle', 'Hold Shift while drawing']];
export function Dialog() {
  const { state: s, run } = useBoard(), dialog = useRef<HTMLDialogElement>(null), name = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (s.dialog && !dialog.current!.open) dialog.current!.showModal();
    if (!s.dialog && dialog.current!.open) dialog.current!.close();
    if (s.dialog === 'library') dialog.current?.querySelector('input')?.focus();
    if (s.dialog === 'rename') name.current?.focus();
    if (s.dialog === 'object-link') dialog.current?.querySelector<HTMLInputElement>('#object-url')?.focus();
    if (s.dialog === 'component-name') {
      const field = dialog.current?.querySelector<HTMLInputElement>('#component-name');
      field?.focus(); field?.select();
    }
  }, [s.dialog]);
  const title = s.dialog === 'library' ? 'Personal component library' : s.dialog === 'help' ? 'Keyboard shortcuts' : s.dialog === 'rename' ? 'Rename drawing' : s.dialog === 'clear' ? 'Clear the canvas?' : s.dialog === 'export' ? 'Export image' : s.dialog === 'import' ? 'Some elements are unsupported' : s.dialog === 'delete-page' ? 'Delete page?' : s.dialog === 'share' ? 'Share read-only link' : s.dialog === 'component-name' ? 'Set component name' : 'Object link';
  const saveName = () => run(a => { a.state.name = renamedProject(name.current!.value, a.state.name); a.closeDialog(); a.persistence.schedule(); });
  return <dialog ref={dialog} id="dialog" className={s.dialog === 'export' ? 'export-dialog' : undefined} aria-labelledby="dialog-title" onCancel={event => { event.preventDefault(); run(a => a.closeDialog()); }} onClose={() => { if (s.dialog) run(a => a.closeDialog()); }} onClick={event => { if (event.target === event.currentTarget) { const rect = event.currentTarget.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) run(a => a.closeDialog()); } }}>
    <div id="dialog-content">{s.dialog && <>
      <div className="dialog-head"><h2 id="dialog-title">{title}</h2><button className="icon-button" data-close aria-label="Close dialog" onClick={() => run(a => a.closeDialog())}><Icon name="close" /></button></div>
      {s.dialog === 'help' && <>{[...shortcuts, ['Group / Ungroup selection', '⌘g / ⌘⇧g'], ['Enter group', 'Double-click / Enter'], ['Exit group', 'Escape'], ['Toggle grid', "⌘'"], ['Toggle zen mode / Exit zen mode', 'Option+z / Escape']].map(([label, key]) => <div className="shortcut-row" key={label}><span>{label}</span><kbd>{key}</kbd></div>)}<p style={{ fontSize: 12 }}>Use Ctrl instead of ⌘ and Alt instead of Option on Windows and Linux. Paste images with ⌘v or Ctrl+v, or use Paste in the right-click menu. Drag the circle above any selected object or multi-selection (below a table) to rotate it; hold Shift to snap to 15° steps. Frame contents rotate together. This local remake supports shapes, text, tables, frames, and images. Live collaboration is not included.</p></>}
      {s.dialog === 'rename' && <><label className="field-label">Drawing name<input ref={name} id="drawing-name" maxLength={100} defaultValue={projectNameLabel(s.name)} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) saveName(); }} /></label><div className="dialog-actions"><button className="action-button primary" id="confirm-name" onClick={saveName}>Save name</button></div></>}
      {s.dialog === 'component-name' && s.componentNaming && <ComponentNameForm id={s.componentNaming} />}
      {s.dialog === 'object-link' && s.objectLink && <form onSubmit={event => { event.preventDefault(); const input = event.currentTarget.elements.namedItem('object-url') as HTMLInputElement; run(a => a.objects.applyLink(input.value)); }}>
        <label className="field-label">Link address<input name="object-url" id="object-url" type="text" inputMode="url" defaultValue={s.objectLink.value} placeholder="https://example.com" aria-describedby="object-link-error" autoComplete="off" spellCheck={false} /></label>
        <p id="object-link-error" role="alert">{s.objectLink.error}</p>
        {s.objectLink.value && <a href={s.objectLink.value} target="_blank" rel="noopener noreferrer">Open link</a>}
        <div className="dialog-actions"><button type="button" className="action-button" onClick={() => run(a => a.objects.applyLink(''))}>Remove link</button><button type="submit" className="action-button primary">Save link</button></div>
      </form>}
      {s.dialog === 'clear' && <><p>This removes every element on this page. You can undo this while the project stays open.</p><div className="dialog-actions"><button className="action-button" id="cancel-clear" onClick={() => run(a => a.closeDialog())}>Cancel</button><button className="action-button danger" id="confirm-clear" onClick={() => run(a => { a.state.elements = []; a.state.layers = {}; a.state.selected.clear(); a.state.editingGroup = null; a.state.pan = { x: 0, y: 0 }; a.closeDialog(); a.commit(); })}>Clear canvas</button></div></>}
      {s.dialog === 'delete-page' && <><p>Delete “{s.pages.find(page => page.id === s.deletingPage)?.name}” and everything on it? This cannot be undone.{s.pages.some(page => page.id !== s.deletingPage && (page.id === s.activePageId ? s.elements : page.elements).some(element => referencesOf(element).some(ref => ref.pageId === s.deletingPage))) && ' Formulas on other pages that use it will show an error.'}</p><div className="dialog-actions"><button className="action-button" onClick={() => run(a => a.closeDialog())}>Cancel</button><button id="confirm-delete-page" className="action-button danger" onClick={() => run(a => { const id = a.state.deletingPage; a.closeDialog(); if (id) a.workspace.deletePage(id); })}>Delete page</button></div></>}
      {s.dialog === 'import' && <><p>This file contains {s.importInfo.skipped} unsupported element{s.importInfo.skipped > 1 ? 's' : ''}, such as images with missing files. Opening it will import {s.importInfo.count} supported elements.</p><div className="dialog-actions"><button id="cancel-import" className="action-button" onClick={() => run(a => { a.files.pending = null; a.closeDialog(); })}>Cancel</button><button id="confirm-import" className="action-button primary" onClick={() => run(a => { const pending = a.files.pending!; a.closeDialog(); if (pending.project) a.workspace.replaceProject(pending.project); else a.files.replace(pending.result, pending.name); a.files.pending = null; })}>Import supported elements</button></div></>}
      {s.dialog === 'library' && <ComponentLibrary />}
      {s.dialog === 'export' && <ExportDialog />}
      {s.dialog === 'share' && <ShareDialog />}
    </>}</div>
  </dialog>;
}
