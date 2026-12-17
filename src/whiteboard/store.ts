import type { FormulaReference, NumberBlockData } from '../formulas';
import type { InlineResultFormat } from '../formula-text';
import { enableMapSet, produce, current, isDraft, type Draft } from 'immer';
import { DEFAULT_STYLE, History } from '../scene';
import type { ArrowType, Box, Element, Marks, Point, Style, Tool } from '../types';
import { defaultProjectName } from './project-name';
import { blankPage, type CanvasPage, type Layers, type PageScene, type ReferencePatch } from './project';
import type { FlowchartPreview } from './flowchart';
import { NOTE_BACKGROUND, NOTE_INK } from '../notes';
import type { Axis, CellIndex, Table } from '../table';
enableMapSet();
export const DEFAULT_PREFERENCES = { minimap: false, canvasProperties: false, arrowBinding: true, toolbarHints: true, zenMode: false };
export const DEFAULT_NOTE_STYLE: Style = { ...DEFAULT_STYLE, backgroundColor: NOTE_BACKGROUND, strokeColor: NOTE_INK, fillStyle: 'solid', roughness: 0, textAlign: 'center' };
export type Preference = keyof typeof DEFAULT_PREFERENCES;
export type IconTextSize = 'small' | 'medium' | 'large';
export type Gesture =
  | { kind: 'pan'; start: Point; pan: Point }
  | { kind: 'draw'; start: Point; id: string }
  | { kind: 'draw-table'; start: Point; pressedAt: Point; table: Table; dragged: boolean }
  | { kind: 'endpoint'; end: 'startBinding' | 'endBinding'; originals: Element[] }
  | { kind: 'bend'; start: Point; anchor: Point; index: number; original: Element }
  | { kind: 'move'; start: Point; anchor: Point; originals: Element[]; followers: Element[]; duplicate?: { ids: string[]; selection: Set<string>; editingGroup: string | null }; cell?: CellIndex }
  | { kind: 'resize'; start: Point; sideAnchor?: Point; handle: string; box: Box; angle: number; originals: Element[]; followers: Element[] }
  | { kind: 'rotate'; center: Point; startAngle: number; initialAngle: number; delta: number; box: Box; originals: Element[]; followers: Element[] }
  | { kind: 'marquee'; start: Point; current: Point; initial: Set<string> }
  | { kind: 'erase'; snapshot: Element[] }
  | { kind: 'cells'; tableId: string; anchor: CellIndex }
  | { kind: 'track'; axis: Axis; index: number; start: Point; original: Element }
  | { kind: 'formula-cells'; tableId: string; from: CellIndex; start: number };
export interface ClipboardOrigin { projectId: string; pageId: string }
export interface CanvasClipboard { type: 'sketchify-clipboard'; elements: Element[]; origin?: ClipboardOrigin }
export interface FormulaDraft { start: number; end: number; inline?: { start: number; end: number }; active: number; picked?: true }
export interface FormulaEditData { references: FormulaReference[]; formats: InlineResultFormat[]; format?: NumberBlockData['format'] }
export interface PickedFormulaName { name: string; targetId: string }
// Cell keys, so a selection stays on the same cells when rows and columns change.
export interface TableSelection { tableId: string; anchor: string; focus: string }
// The grid line or cell under the pointer; `row` and `column` count lines.
export interface TableHover { tableId: string; rowLine: number | null; columnLine: number | null; row: number; column: number }
export interface State {
  restored: boolean;
  drawingId?: string;
  projectId?: string;
  pages: CanvasPage[]; activePageId: string; layers: Layers; sidebar: boolean; sidebarWidth: number | null;
  deletingPage: string | null;
  elements: Element[]; selected: Set<string>; tool: Tool; locked: boolean; style: Style; noteStyle: Style;
  arrowType: ArrowType;
  pan: Point; zoom: number; background: string; theme: 'light' | 'dark'; grid: boolean;
  preferences: typeof DEFAULT_PREFERENCES; menuPage: 'main' | 'preferences'; iconTextSize: IconTextSize;
  panel: boolean; gesture: Gesture | null; space: boolean; clipboard: CanvasClipboard | null; name: string;
  editing: { id: string; element: Element; fresh: boolean; container?: Element; formula?: FormulaDraft; formulaData: FormulaEditData; pickedNames?: Map<string, PickedFormulaName>; literalPrefix?: '=' | "'=" } | null;
  frameEditing: string | null;
  tableSelection: TableSelection | null; tableHover: TableHover | null;
  numberHint: string | null;
  editingGroup: string | null;
  connectorHint: Point | null;
  flowchart: FlowchartPreview | null;
  menu: boolean; dialog: 'library' | 'help' | 'rename' | 'clear' | 'export' | 'import' | 'object-link' | 'component-name' | 'delete-page' | 'share' | null;
  contextMenu: { x: number; y: number; point: Point; componentId?: string } | null; styleClipboard: Style | null;
  tableMenu: { axis: Axis; x: number; y: number } | null;
  objectLink: { ids: string[]; value: string; error: string } | null;
  componentNaming: string | null;
  saveState: string; toast: { message: string; error: boolean } | null;
  marks: Marks; linkTarget: string | null; linkURL: string; linkError: string;
  canUndo: boolean; canRedo: boolean; cursor: string | null;
  importInfo: { skipped: number; count: number };
}
export function initialState(width = 1440): State {
  return {
    restored: false,
    pages: [blankPage('Page 1', 'page-1')], activePageId: 'page-1', layers: {}, sidebar: false, sidebarWidth: null, deletingPage: null,
    elements: [], selected: new Set(), tool: 'selection', locked: false, style: { ...DEFAULT_STYLE },
    arrowType: 'straight',
    noteStyle: { ...DEFAULT_NOTE_STYLE },
    pan: { x: 0, y: 0 }, zoom: 1, background: '#ffffff', theme: 'light', grid: false,
    preferences: { ...DEFAULT_PREFERENCES }, menuPage: 'main', iconTextSize: 'medium',
    panel: width > 760, gesture: null, space: false, clipboard: null, numberHint: null, name: defaultProjectName(), editing: null, frameEditing: null, tableSelection: null, tableHover: null, editingGroup: null, connectorHint: null,
    flowchart: null, menu: false, dialog: null, saveState: 'Saved on this device', toast: null,
    contextMenu: null, tableMenu: null, styleClipboard: null, objectLink: null, componentNaming: null,
    marks: {}, linkTarget: null, linkURL: '', linkError: '', canUndo: false, canRedo: false, cursor: null, importInfo: { skipped: 0, count: 0 },
  };
}
export function snapshot<T>(value: T): T {
  if (isDraft(value)) return structuredClone(current(value));
  // Filtered selections are ordinary arrays whose members can still be drafts.
  if (Array.isArray(value)) return value.map(item => snapshot(item)) as T;
  return structuredClone(value);
}
function applyPatch(s: State, patch: ReferencePatch, expected: ReferencePatch['from'], next: ReferencePatch['from']) {
  const element = s.pages.find(page => page.id === patch.pageId)?.elements.find(element => element.id === patch.elementId);
  const ref = element?.[patch.field]?.references[patch.index];
  // A reference edited since then is left as the user wrote it.
  if (!ref || ref.targetId !== expected.targetId || ref.endId !== expected.endId) return;
  ref.targetId = next.targetId;
  if (next.endId) ref.endId = next.endId; else delete ref.endId;
}
export function createStore(initial = initialState()) {
  let state = initial, draft: Draft<State> | null = null;
  const listeners = new Set<() => void>();
  const histories = new Map<string, History<PageScene>>();
  const scene = (): PageScene => ({ elements: snapshot((draft || state).elements), layers: snapshot((draft || state).layers) });
  const history = () => {
    const id = (draft || state).activePageId;
    if (!histories.has(id)) histories.set(id, new History(scene()));
    return histories.get(id)!;
  };
  history();
  return {
    get state(): State { return draft || state; },
    getSnapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    change(recipe: (state: State) => void) {
      if (draft) { recipe(draft); return; }
      const next = produce(state, value => {
        draft = value;
        try { recipe(value); } finally { draft = null; }
      });
      if (next !== state) { state = next; listeners.forEach(listener => listener()); }
    },
    commit(linked: ReferencePatch[] = []) {
      const h = history(); h.commit(linked.length ? { ...scene(), linked } : scene());
      this.change(s => { s.canUndo = h.canUndo; s.canRedo = h.canRedo; });
    },
    resetHistory(all = false) {
      if (all) histories.clear();
      histories.set(this.state.activePageId, new History(scene()));
      this.change(s => { s.canUndo = false; s.canRedo = false; });
    },
    pageHistory() {
      const h = history();
      for (const id of histories.keys()) if (!this.state.pages.some(page => page.id === id)) histories.delete(id);
      this.change(s => { s.canUndo = h.canUndo; s.canRedo = h.canRedo; });
    },
    travel(direction: 'undo' | 'redo') {
      const h = history();
      const leaving = direction === 'undo' && h.canUndo ? h.entries[h.index].linked : undefined;
      const entering = direction === 'redo' && h.canRedo ? h.entries[h.index + 1].linked : undefined;
      this.change(s => {
        for (const patch of leaving ?? []) applyPatch(s, patch, patch.to, patch.from);
        for (const patch of entering ?? []) applyPatch(s, patch, patch.from, patch.to);
      });
      this.change(s => { const { elements, layers } = h[direction](); Object.assign(s, { elements, layers }); s.selected.clear(); s.tableSelection = null; s.tableHover = null; s.editingGroup = null; s.canUndo = h.canUndo; s.canRedo = h.canRedo; });
    },
  };
}
export type Store = ReturnType<typeof createStore>;
