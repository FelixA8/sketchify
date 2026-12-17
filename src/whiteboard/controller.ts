import type { DrawingSession } from '../dashboard/session';
import { createElement, pointInElementBounds, sceneBounds, uid } from '../scene';
import type { ArrowType, Element, Point, Style, Tool } from '../types';
import { selectedElements, screenToWorld, measureText } from './canvas';
import { createPersistence, loadStorage } from './persistence';
import { snapshot, type Store, type State, type Preference, type ClipboardOrigin } from './store';
import { TextSession } from './text-session';
import { FileActions } from './files';
import { mountGestures } from './gestures';
import { mountKeyboard } from './keyboard';
import { copyElements, ObjectActions, selectionWithChildren } from './object-actions';
import { rewriteReferences } from '../formula-text';
import { usesOtherPages } from '../formulas';
import { workbook, type ReferencePatch } from './project';
import { ImageActions } from './image-actions';
import { fitBoundLabels, textContainer } from '../bound-text';
import { bindEndpoint, bindingKeys, connectorPoints, isConnector, setArrowType, setConnectorRoute, syncConnectors } from '../connectors';
import { HANDWRITING_FONT, EXCALIFONT } from '../fonts';
import { selectionGroup } from './groups';
import { WorkspaceActions } from './workspace-actions';
import { layerModel, visibleElements } from './layers';
import { NOTE_MIN_SIZE, NOTE_SIZE } from '../notes';
import { isNumberBlock } from '../formulas';
import { NumberSession } from './number-session';
import { TableSession } from './table-session';
import { isTable } from '../table';
import { snapToGrid } from '../grid';
import { findTemplate } from '../templates';
export class Controller {
  readonly text: TextSession;
  readonly numbers: NumberSession;
  readonly tables: TableSession;
  readonly files: FileActions;
  readonly objects: ObjectActions;
  readonly images: ImageActions;
  readonly workspace: WorkspaceActions;
  readonly persistence: ReturnType<typeof createPersistence>;
  readonly abort = new AbortController();
  private toastTimer?: ReturnType<typeof setTimeout>;
  private returnFocus: HTMLElement | null = null;
  private fontRefreshPending = false;
  private layerNavigationFrame: number | null = null;
  constructor(readonly store: Store, readonly root: HTMLElement, readonly session?: DrawingSession) {
    this.persistence = createPersistence(store, (message, error) => this.toast(message, error), session);
    this.text = new TextSession(this); this.files = new FileActions(this); this.objects = new ObjectActions(this);
    this.images = new ImageActions(this);
    this.workspace = new WorkspaceActions(this); this.numbers = new NumberSession(this); this.tables = new TableSession(this);
  }
  /** Reference changes on other pages, recorded with the next history entry. */
  linked: ReferencePatch[] = [];
  get state() { return this.store.state; }
  get canvas() { return this.get<HTMLCanvasElement>('canvas'); }
  get ctx() { return this.canvas.getContext('2d')!; }
  get width() { return this.canvas.clientWidth; }
  get height() { return this.canvas.clientHeight; }
  get<T extends HTMLElement = HTMLElement>(id: string) { return this.root.querySelector<T>(`#${id}`)!; }
  run(fn: () => void) { this.store.change(fn); }
  listen<K extends keyof WindowEventMap>(target: EventTarget, type: K, fn: (event: WindowEventMap[K]) => void, options: AddEventListenerOptions = {}) {
    target.addEventListener(type, (event => this.run(() => fn(event as WindowEventMap[K]))) as EventListener, { ...options, signal: this.abort.signal });
  }
  mount() {
    this.store.change(s => { s.panel = innerWidth > 760; });
    let error = '';
    try { error = loadStorage(this.store, this.session ?? localStorage); }
    catch { error = 'Saved data could not be read. You can open an exported .excalidraw file from the menu.'; }
    this.run(() => { this.state.drawingId = this.session?.id; for (const element of this.state.elements) if (element.type === 'text') this.measure(element); this.refreshSceneGeometry(); this.refreshDependents(); });
    this.store.resetHistory();
    mountGestures(this); mountKeyboard(this); this.text.mount(); this.files.mount();
    this.listen(this.get('properties'), 'input', event => {
      const input = event.target as HTMLInputElement;
      if (input.id === 'opacity') this.applyStyle('opacity', Number(input.value), false);
      if (input.id === 'corner-rounding') this.applyStyle('roundness', { type: 3, value: Number(input.value) }, false);
    });
    this.listen(this.get('properties'), 'change', event => {
      const input = event.target as HTMLInputElement;
      if (input.dataset.color === 'textColor') { const table = this.tableTarget(); if (table) this.tables.setTextColor(table, input.value); }
      else if (input.dataset.color) this.applyStyle(input.dataset.color as 'strokeColor' | 'backgroundColor', input.value);
      if (input.id === 'opacity') this.applyStyle('opacity', Number(input.value));
      if (input.id === 'corner-rounding') this.applyStyle('roundness', { type: 3, value: Number(input.value) });
    });
    this.listen(window, 'blur', () => { this.state.space = false; this.finishGesture(this.state.gesture?.kind === 'draw-table'); this.state.contextMenu = null; this.state.tableMenu = null; });
    this.listen(window, 'resize', () => { this.cancelLayerNavigation(); this.state.contextMenu = null; });
    this.listen(window, 'hashchange', () => this.objects.followObjectLink());
    this.run(() => this.objects.followObjectLink());
    if (this.session) document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.persistence.persist();
    }, { signal: this.abort.signal });
    this.listen(window, 'beforeunload', () => { this.text.finish(); this.finishFrameName(); this.persistence.persist(); });
    this.listen(document, 'pointerdown', event => {
      this.cancelLayerNavigation();
      const target = event.target as HTMLElement;
      if (!target.closest('#canvas, #text-editor, #formula-suggestions, [data-formula-reference], #properties, #text-formatting, #style-toggle')) this.text.finish();
      if (!target.closest('#menu, #menu-button')) this.state.menu = false;
      if (!target.closest('#object-context-menu')) this.state.contextMenu = null;
      if (!target.closest('.table-control, .table-menu')) this.state.tableMenu = null;
    });
    if (error) this.toast(error, true); else this.persistence.schedule();
    for (const family of [HANDWRITING_FONT, EXCALIFONT]) if (document.fonts && !document.fonts.check(`32px ${family}`, 'Aa Ą Я Ω ∑ Ѣ \u0301')) {
      void document.fonts.load(`32px ${family}`, 'Aa Ą Я Ω ∑ Ѣ \u0301').then(fonts => {
        if (this.abort.signal.aborted || !fonts.length) return;
        this.run(() => { this.fontRefreshPending = true; this.refreshFonts(); });
      }).catch(() => {});
    }
    this.store.change(s => { s.restored = true; });
    // Skipped when saved work is unreadable, so saving the template cannot overwrite it.
    if (!error) this.run(() => this.openRequestedTemplate());
  }
  private openRequestedTemplate() {
    const url = new URL(window.location.href), template = findTemplate(url.searchParams.get('template'));
    if (!template) return;
    const added = this.workspace.addTemplatePage(template.name, template.create());
    // Once the copy is saved, a refresh must reopen it instead of adding another.
    if (!this.persistence.persist()) return;
    url.searchParams.delete('template');
    window.history.replaceState(window.history.state, '', url);
    if (added) this.toast('Added as a new page. Your other pages are in Pages and layers.');
  }
  dispose() {
    this.abort.abort();
    if (this.layerNavigationFrame !== null) cancelAnimationFrame(this.layerNavigationFrame);
    this.text.dispose(); this.persistence.dispose(); clearTimeout(this.toastTimer); this.files.dispose();
  }
  toast(message: string, error = false) {
    this.store.change(s => { s.toast = { message, error }; }); clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.store.change(s => { s.toast = null; }), error ? 7000 : 3500);
  }
  syncGeometry() { fitBoundLabels(this.state.elements, this.ctx, this.state.grid ? 'grown' : undefined); syncConnectors(this.state.elements); }
  refreshSceneGeometry() { this.numbers.refresh(); this.syncGeometry(); }
  /** Rewrites reference text on every page that names another, after a page or its contents are renamed. */
  respellPages(local = true) {
    const s = this.state;
    // `local` also respells a page whose formulas stay on it, as after renaming one of its tables.
    if (local || usesOtherPages(s.elements, s.activePageId)) rewriteReferences(s.elements, workbook(s));
    for (const page of s.pages) if (page.id !== s.activePageId && usesOtherPages(page.elements, page.id)) rewriteReferences(page.elements, workbook(s, page.id));
  }
  /** Recalculates the other pages that read across pages, so exports and shares hold current values. */
  refreshDependents() {
    const s = this.state;
    for (const page of s.pages) {
      if (page.id === s.activePageId || !usesOtherPages(page.elements, page.id) || !this.numbers.refresh(page.elements, page.id)) continue;
      fitBoundLabels(page.elements, this.ctx, s.grid ? 'grown' : undefined); syncConnectors(page.elements);
    }
  }
  private remeasureScene() {
    for (const element of this.state.elements) if (element.type === 'text') this.measure(element);
    this.refreshSceneGeometry();
  }
  private refreshFonts() {
    if (!this.fontRefreshPending || this.state.gesture) return;
    this.fontRefreshPending = false;
    this.remeasureScene(); this.text.refreshFontMetrics(); this.persistence.schedule();
  }
  commit() { this.cancelLayerNavigation(); this.refreshSceneGeometry(); this.refreshDependents(); this.store.commit(this.linked.splice(0)); this.persistence.schedule(); }
  rebindConnectors(originals: Element[]) {
    const ids = new Set(originals.map(element => element.id));
    for (const original of originals) {
      if (!isConnector(original)) continue;
      const element = this.state.elements.find(element => element.id === original.id)!;
      const points = connectorPoints(element);
      if (points.length < 2) continue;
      for (const key of bindingKeys) {
        const binding = original[key];
        if (binding === undefined) delete element[key]; else element[key] = snapshot(binding);
        if (!binding || !ids.has(binding.elementId)) {
          if (this.state.preferences.arrowBinding) bindEndpoint(element, key, points[key === 'startBinding' ? 0 : points.length - 1], this.interactive(), this.state.zoom);
          else if (binding) element[key] = null;
        }
      }
    }
  }
  selected() { return selectedElements(this.state); }
  visible() { return visibleElements(this.state.elements, this.state.layers); }
  isLocked(element: Element) { return layerModel(this.state.elements, this.state.layers).locked.has(element.id); }
  interactive() { return this.visible().filter(element => !this.isLocked(element)); }
  world(x: number, y: number) { return screenToWorld(this.state, x, y); }
  point(event: MouseEvent) { const rect = this.canvas.getBoundingClientRect(); return this.world(event.clientX - rect.left, event.clientY - rect.top); }
  snap(p: Point, bypass = false) { return this.state.grid && !bypass ? snapToGrid(p) : p; }
  frameAt(point: Point) {
    const { elements, layers } = this.state;
    if (!elements.some(element => element.type === 'frame')) return undefined;
    const { hidden, locked } = layerModel(elements, layers);
    for (let index = elements.length - 1; index >= 0; index--) {
      const frame = elements[index];
      if (frame.type === 'frame' && !hidden.has(frame.id) && !locked.has(frame.id) && pointInElementBounds(frame, point)) return frame.id;
    }
  }
  createDrawingElement(tool: Tool, point: Point, anchor = point) {
    if (tool === 'frame') return { ...createElement(tool, point.x, point.y, { roughness: 0, strokeWidth: 1, strokeColor: '#73737d' }), name: 'Frame' };
    if (tool === 'table') {
      const table = this.tables.create(point), frameId = this.frameAt(anchor);
      if (frameId) table.frameId = frameId;
      return table;
    }
    const element = createElement(tool, point.x, point.y, snapshot(tool === 'stickynote' ? this.state.noteStyle : this.state.style));
    if (tool === 'arrow' && this.state.arrowType !== 'straight') setArrowType(element, this.state.arrowType);
    const frameId = this.frameAt(anchor);
    if (frameId) element.frameId = frameId;
    return element;
  }
  measure(element: Element) { measureText(element, this.ctx); }
  editFrameName(id: string) {
    const shape = this.state.elements.find(element => element.id === id);
    if (shape?.type !== 'frame' || this.isLocked(shape)) return;
    this.text.finish(); this.finishFrameName();
    this.objects.select(id); this.state.frameEditing = id;
    this.state.menu = false; this.state.contextMenu = null;
  }
  finishFrameName(cancel = false) {
    const s = this.state, id = s.frameEditing;
    if (!id) return;
    const field = this.get<HTMLInputElement>('frame-name'), name = field?.value.trim() ?? '';
    const shape = s.elements.find(element => element.id === id);
    if (!cancel && field && shape?.type === 'frame' && !this.isLocked(shape) && (name || 'Frame') !== (shape.name || 'Frame')) {
      shape.name = name || 'Frame'; this.commit();
    }
    s.frameEditing = null;
  }
  setTool(tool: Tool) {
    this.text.finish(); const s = this.state; s.tool = tool; s.cursor = null; s.connectorHint = null;
    s.contextMenu = null;
    if (tool !== 'selection') { s.selected.clear(); s.editingGroup = null; }
    if (['hand', 'eraser'].includes(tool)) s.panel = false;
    else if (tool !== 'selection' && innerWidth > 760) s.panel = true;
    s.menu = false;
  }
  applyStyle<K extends keyof Style>(property: K, value: Style[K], final = true) {
    const s = this.state, targets = this.objects.editable();
    const note = s.editing?.container?.type === 'stickynote' || s.tool === 'stickynote' || targets.length > 0 && targets.every(element => element.type === 'stickynote' || element.type === 'text' && s.elements.some(parent => parent.id === element.containerId && parent.type === 'stickynote'));
    if (note && property === 'backgroundColor' && value === 'transparent') return;
    (note ? s.noteStyle : s.style)[property] = value;
    const table = this.tableTarget();
    if (table && !(s.editing && property !== 'backgroundColor')) {
      this.tables.applyStyle(table, property, value);
      if (s.editing) { this.text.resize(); if (final) this.get('text-editor').focus({ preventScroll: true }); }
      else if (final) this.commit(); else this.syncGeometry();
      return;
    }
    if (s.editing) {
      if (note && s.editing.container) Object.assign(s.editing.container, { [property]: snapshot(value) });
      if (!note || property !== 'backgroundColor') Object.assign(s.editing.element, { [property]: value }, note && property === 'fontSize' ? { baseFontSize: value } : {});
      this.text.resize();
      if (final) this.get('text-editor').focus({ preventScroll: true });
      return;
    }
    for (const element of targets) {
      if (property === 'roundness' && element.type !== 'rectangle') continue;
      if (note && property === 'backgroundColor' && element.type === 'text') continue;
      Object.assign(element, { [property]: snapshot(value) }); if (element.type === 'text') this.measure(element);
    }
    if (final) this.commit(); else this.syncGeometry();
  }
  /** The table being styled: the one holding the edited cell, or a single selected table. */
  tableTarget() {
    const s = this.state;
    if (s.editing) return s.editing.container && this.tables.table(s.editing.container.id);
    const tables = this.selected().filter(isTable);
    return tables.length === 1 && this.selected().every(element => element === tables[0] || element.containerId === tables[0].id) ? tables[0] : undefined;
  }
  duplicate() {
    const copies = this.objects.copies({ x: 20, y: 20 });
    this.state.elements.push(...copies); this.state.selected = new Set(copies.map(e => e.id)); this.commit();
  }
  changeArrowType(type: ArrowType) {
    const s = this.state;
    if (s.tool === 'arrow' && !s.selected.size) {
      if (s.arrowType === type) return;
      s.arrowType = type;
      this.persistence.schedule();
      return;
    }
    const arrows = this.objects.editable().filter(element => element.type === 'arrow');
    if (!arrows.length) return;
    for (const arrow of arrows) setArrowType(arrow, type);
    this.commit();
  }
  setTextAlignment<K extends 'textAlign' | 'verticalAlign'>(property: K, value: NonNullable<Element[K]>) {
    const s = this.state, table = this.tableTarget();
    if (table) {
      if (s.editing) {
        s.editing.element[property] = value;
        this.text.resize(); this.get('text-editor').focus({ preventScroll: true });
      } else { this.tables.setAlignment(table, property, value as string); this.commit(); }
      return;
    }
    if (s.editing) {
      const element = s.editing.element;
      if (element.containerId && !['rectangle', 'stickynote'].includes(s.editing.container?.type ?? '') || property === 'verticalAlign' && !element.containerId) return;
      element[property] = value;
      if (s.editing.container?.type === 'stickynote') s.editing.container[property] = value;
      if (!element.containerId && property === 'textAlign') s.style.textAlign = value as Element['textAlign'];
      this.text.resize(); this.get('text-editor').focus({ preventScroll: true }); return;
    }
    if (!s.selected.size && s.tool === 'text' && property === 'textAlign') s.style.textAlign = value as Element['textAlign'];
    for (const selected of this.selected()) {
      const parent = ['rectangle', 'stickynote'].includes(selected.type) ? selected : s.elements.find(element => element.id === selected.containerId);
      const text = selected.type === 'text' ? selected : s.elements.find(element => element.type === 'text' && element.containerId === selected.id);
      if (this.isLocked(selected) || parent && this.isLocked(parent) || text && this.isLocked(text)) continue;
      if (parent && ['rectangle', 'stickynote'].includes(parent.type)) {
        parent[property] = value;
        if (text) text[property] = value;
      } else if (selected.type === 'text' && !selected.containerId && property === 'textAlign') {
        selected.textAlign = value as Element['textAlign']; s.style.textAlign = selected.textAlign; this.measure(selected);
      }
    }
    this.commit();
  }
  setTextWidth(width?: number) {
    const s = this.state, text = s.editing ? [s.editing.element] : this.objects.editable().filter(element => element.type === 'text');
    for (const element of text) {
      if (width && Number.isFinite(width)) element.textWidth = Math.max(8, Math.min(10000, width));
      else delete element.textWidth;
      this.measure(element);
    }
    if (s.editing) this.text.resize(); else this.commit();
  }
  removeElements(ids: Set<string>, final = true) {
    const unlocked = new Set(this.state.elements.filter(element => ids.has(element.id) && !this.isLocked(element)).map(element => element.id));
    const removed = new Set(selectionWithChildren(this.state.elements, unlocked).filter(element => !this.isLocked(element)).map(element => element.id));
    this.state.elements = this.state.elements.filter(element => !removed.has(element.id));
    for (const element of this.state.elements) {
      if (element.frameId && removed.has(element.frameId)) element.frameId = null;
      if (element.containerId && removed.has(element.containerId)) element.containerId = null;
      if (Array.isArray(element.boundElements)) element.boundElements = element.boundElements.filter(bound => !removed.has(bound.id));
    }
    this.state.selected.clear();
    if (this.state.editingGroup && !this.state.elements.some(element => element.groupIds.includes(this.state.editingGroup!))) this.state.editingGroup = null;
    if (final) this.commit();
  }
  removeSelected() { this.removeElements(new Set(this.objects.editable().map(element => element.id))); }
  history(direction: 'undo' | 'redo') { this.cancelLayerNavigation(); this.text.finish(); this.state.contextMenu = null; this.store.travel(direction); this.respellPages(false); this.remeasureScene(); this.refreshDependents(); this.persistence.schedule(); }
  theme(theme: State['theme']) { this.state.theme = theme; this.persistence.schedule(); }
  togglePreference(key: Preference | 'grid') {
    this.state.connectorHint = null;
    if (key === 'grid') this.state.grid = !this.state.grid;
    else this.state.preferences[key] = !this.state.preferences[key];
    if ((key === 'canvasProperties' || key === 'minimap') && this.state.preferences[key] && innerWidth <= 760) this.state.panel = false;
    if (key === 'zenMode') {
      this.state.menu = false;
      this.state.contextMenu = null;
      this.canvas.focus({ preventScroll: true });
    }
    this.persistence.schedule();
  }
  zoom(next: number, anchor = { x: this.width / 2, y: this.height / 2 }) {
    this.cancelLayerNavigation();
    this.text.finish(); const p = this.world(anchor.x, anchor.y), s = this.state;
    s.zoom = Math.max(.1, Math.min(5, next)); s.pan = { x: anchor.x - p.x * s.zoom, y: anchor.y - p.y * s.zoom }; this.persistence.schedule();
  }
  fit(reserveProperties = false) {
    this.cancelLayerNavigation();
    this.text.finish(); const s = this.state;
    const visible = this.visible();
    if (!visible.length) { s.pan = { x: 0, y: 0 }; s.zoom = 1; return; }
    const workspace = this.get('workspace');
    const b = sceneBounds(visible), desktop = innerWidth > 760;
    const left = desktop && s.sidebar && !s.preferences.zenMode ? workspace.getBoundingClientRect().right || 16 + (s.sidebarWidth ?? 168) : 60;
    const right = desktop && reserveProperties ? 272 : desktop && !this.get('properties').hidden ? 240 : 60;
    s.zoom = Math.max(.1, Math.min(1.5, (this.width - left - right) / Math.max(b.width, 1), (this.height - 240) / Math.max(b.height, 1)));
    s.pan = { x: left + (this.width - left - right - b.width * s.zoom) / 2 - b.x * s.zoom, y: (this.height - b.height * s.zoom) / 2 - b.y * s.zoom - (innerWidth <= 760 ? 30 : 0) };
    this.persistence.schedule();
  }
  revealLayer(elements: Element[]) {
    if (!elements.length) return;
    const s = this.state, mobile = innerWidth <= 760;
    const workspace = this.get('workspace'), inspector = this.get('properties');
    const toolbar = this.get('toolbar').getBoundingClientRect();
    const header = this.root.querySelector('.top-left')!.getBoundingClientRect();
    const footer = this.root.querySelector('.bottom-left')!.getBoundingClientRect();
    const top = mobile ? header.bottom || 64 : toolbar.bottom || 72;
    const bottom = mobile ? toolbar.top || this.height - 136 : footer.top || this.height - 64;
    let right = this.width;
    if (s.panel) {
      const style = window.getComputedStyle(inspector);
      const offset = Number.parseFloat(style.right) || (mobile ? 12 : 16);
      const width = Number.parseFloat(style.width) || 204;
      right = inspector.getBoundingClientRect().left || this.width - offset - width;
    }
    const overview = this.root.querySelector('.canvas-overview')?.getBoundingClientRect();
    if (overview?.width) {
      const density = Number.parseFloat(window.getComputedStyle(this.root).getPropertyValue('--panel-density')) || 1;
      right = mobile || !s.panel ? Math.min(right, overview.left) : right - overview.width - 16 * density;
    }
    let left = s.sidebar && !mobile ? workspace.getBoundingClientRect().right || 16 + (s.sidebarWidth ?? 168) : 0;
    const closeSidebar = s.sidebar && (mobile || right - left <= 72);
    if (closeSidebar) { s.sidebar = false; left = 0; this.canvas.focus({ preventScroll: true }); }

    const b = sceneBounds(elements);
    const start = { x: b.x * s.zoom + s.pan.x, y: b.y * s.zoom + s.pan.y };
    const clipped = start.x < left || start.y < top || start.x + b.width * s.zoom > right || start.y + b.height * s.zoom > bottom;
    if (clipped && right > left && bottom > top) {
      const padding = Math.min(36, (right - left) / 4, (bottom - top) / 4);
      const zoom = Math.max(.1, Math.min(5, (right - left - 2 * padding) / Math.max(b.width, 1), (bottom - top - 2 * padding) / Math.max(b.height, 1)));
      const pan = { x: (left + right) / 2 - (b.x + b.width / 2) * zoom, y: (top + bottom) / 2 - (b.y + b.height / 2) * zoom };
      this.animateLayerNavigation(pan, zoom);
    } else if (closeSidebar) this.persistence.schedule();
  }
  cancelLayerNavigation() {
    if (this.layerNavigationFrame === null) return;
    cancelAnimationFrame(this.layerNavigationFrame);
    this.layerNavigationFrame = null;
    this.persistence.schedule();
  }
  private animateLayerNavigation(pan: Point, zoom: number) {
    const finish = () => {
      this.state.pan = pan; this.state.zoom = zoom;
      this.persistence.schedule();
    };
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { finish(); return; }

    const anchor = { x: this.width / 2, y: this.height / 2 };
    const start = this.world(anchor.x, anchor.y), startZoom = this.state.zoom;
    const end = { x: (anchor.x - pan.x) / zoom, y: (anchor.y - pan.y) / zoom };
    let started: number | undefined;
    const step = (time: number) => {
      started ??= time;
      const progress = Math.min(1, (time - started) / 300);
      if (progress === 1) { this.layerNavigationFrame = null; this.run(finish); return; }

      const frame = this.layerNavigationFrame;
      if (progress > 0) {
        const eased = progress * progress * (3 - 2 * progress);
        const frameZoom = startZoom * (zoom / startZoom) ** eased;
        this.run(() => {
          this.state.zoom = frameZoom;
          this.state.pan = {
            x: anchor.x - (start.x + (end.x - start.x) * eased) * frameZoom,
            y: anchor.y - (start.y + (end.y - start.y) * eased) * frameZoom,
          };
        });
      }
      // The canvas subscriber must queue its paint before the next camera step.
      if (this.layerNavigationFrame === frame) this.layerNavigationFrame = requestAnimationFrame(step);
    };
    this.layerNavigationFrame = requestAnimationFrame(step);
  }
  openDialog(kind: NonNullable<State['dialog']>, active = document.activeElement as HTMLElement) {
    this.returnFocus = active.closest('#menu') ? this.get('menu-button') : active;
    this.text.finish(); this.state.menu = false; this.state.dialog = kind;
  }
  closeDialog() {
    this.state.dialog = null;
    this.state.componentNaming = null;
    const dialog = this.get<HTMLDialogElement>('dialog');
    if (dialog.open) dialog.close();
    this.returnFocus?.focus();
  }
  action(action: string) {
    switch (action) {
      case 'open': this.get<HTMLInputElement>('open-file').click(); break;
      case 'save': this.files.save(); break;
      case 'share': this.workspace.finish(); this.openDialog('share'); break;
      case 'export': if (!this.state.elements.length) this.toast('Draw something before exporting an image.'); else this.openDialog('export'); break;
      case 'rename': case 'help': this.openDialog(action); break;
      case 'preferences': this.state.menuPage = 'preferences'; this.state.menu = true; return;
      case 'clear': if (!this.state.elements.length) this.toast('The canvas is already empty.'); else this.openDialog('clear'); break;
      case 'grid': this.togglePreference('grid'); break;
      case 'light': case 'dark': this.theme(action); break;
      case 'duplicate': this.duplicate(); break;
      case 'delete': this.removeSelected(); break;
      case 'back': case 'front': this.objects.layer(action); break;
    }
    if (!['light', 'dark', 'grid'].includes(action)) this.state.menu = false;
  }
  insert(elements: Element[], point?: Point, origin?: ClipboardOrigin) {
    if (!elements.length) return;
    const b = sceneBounds(elements), center = this.world(this.width / 2, this.height / 2);
    const s = this.state;
    const sameProject = !!s.projectId && origin?.projectId === s.projectId;
    const samePage = sameProject && origin.pageId === s.activePageId;
    const offset = point ? { x: point.x - b.x, y: point.y - b.y } : { x: center.x - b.x - b.width / 2, y: center.y - b.y - b.height / 2 };
    const copies = copyElements(elements, offset, [], { destination: s.elements, samePage, from: sameProject ? origin.pageId : undefined, to: s.activePageId });
    if (copies.some(isNumberBlock)) s.projectId ??= uid();
    if (!copies.some(element => element.type === 'frame')) {
      const frameId = this.frameAt(point ?? center);
      if (frameId) for (const element of copies) element.frameId = frameId;
    }
    this.state.elements.push(...copies); this.state.selected = new Set(copies.map(e => e.id)); this.state.tool = 'selection'; this.state.editingGroup = null;
    if (innerWidth > 760) this.state.panel = true; this.commit();
  }
  finishGesture(cancel = false) {
    if (cancel) this.cancelLayerNavigation();
    const s = this.state, gesture = s.gesture; s.connectorHint = null; if (!gesture) return; s.gesture = null; s.cursor = null;
    if (cancel) {
      if (gesture.kind === 'draw') s.elements = s.elements.filter(e => e.id !== gesture.id);
      else if (gesture.kind === 'track') Object.assign(s.elements.find(element => element.id === gesture.original.id)!, snapshot(gesture.original));
      else if (gesture.kind === 'erase') s.elements = snapshot(gesture.snapshot);
      else if (gesture.kind === 'bend') {
        const { original } = gesture, index = s.elements.findIndex(element => element.id === original.id);
        s.elements[index] = snapshot(original);
      }
      else if ('originals' in gesture) for (const original of [...gesture.originals, ...('followers' in gesture ? gesture.followers : [])]) {
        const element = s.elements.find(e => e.id === original.id)!;
        Object.assign(element, snapshot(original));
        for (const key of bindingKeys) if (original[key] === undefined) delete element[key];
      }
      if (gesture.kind === 'move' && gesture.duplicate) {
        const { ids, selection, editingGroup } = gesture.duplicate, copied = new Set(ids);
        s.elements = s.elements.filter(element => !copied.has(element.id));
        s.selected = new Set(selection);
        s.editingGroup = editingGroup;
      }
    } else if (gesture.kind === 'draw-table') {
      s.elements.push(gesture.table);
      if (!s.locked) { s.tool = 'selection'; s.selected = new Set([gesture.table.id]); }
    } else if (gesture.kind === 'draw') {
      const element = s.elements.find(e => e.id === gesture.id)!;
      const b = sceneBounds([element]);
      if (element.type === 'stickynote') {
        const click = b.width < 5 && b.height < 5;
        Object.assign(element, b, { width: click ? NOTE_SIZE : Math.max(NOTE_MIN_SIZE, b.width), height: click ? NOTE_SIZE : Math.max(NOTE_MIN_SIZE, b.height) });
        element.baseHeight = element.height;
        this.text.edit({ x: element.x, y: element.y }, element); this.commit(); return;
      }
      const tooSmall = element.type === 'frame' ? b.width < 2 || b.height < 2 : b.width < 2 && b.height < 2;
      if (tooSmall) s.elements = s.elements.filter(e => e.id !== gesture.id);
      else {
        if (['rectangle', 'ellipse', 'diamond', 'frame'].includes(element.type)) Object.assign(element, b);
        if (!s.locked) { s.tool = 'selection'; s.selected = new Set([element.id]); }
      }
    }
    if (cancel) this.syncGeometry();
    else if (gesture.kind === 'move' && gesture.cell && s.selected.size === 1) {
      const table = this.tables.table([...s.selected][0]);
      if (table) this.tables.select(table, gesture.cell);
    }
    this.refreshFonts();
    if (!cancel && !['pan', 'marquee', 'cells', 'formula-cells'].includes(gesture.kind)) this.commit(); else this.persistence.schedule();
  }
  keyboardInsert() {
    const s = this.state, p = this.world(this.width / 2, this.height / 2), selected = this.selected();
    const group = selected[0] && selectionGroup(selected[0], s.editingGroup);
    if (s.tool === 'text') this.text.edit(p);
    else if (s.tool === 'stickynote') {
      const note = this.createDrawingElement('stickynote', { x: p.x - NOTE_SIZE / 2, y: p.y - NOTE_SIZE / 2 }, p);
      s.elements.push(note); this.text.edit(p, note); this.commit();
    }
    else if (s.tool === 'table') {
      const table = this.createDrawingElement('table', p);
      table.x -= table.width / 2; table.y -= table.height / 2;
      s.elements.push(table); s.selected = new Set([table.id]); if (!s.locked) s.tool = 'selection'; this.commit();
    }
    else if (!['selection', 'hand', 'eraser'].includes(s.tool)) {
      const element = { ...this.createDrawingElement(s.tool, { x: p.x - 80, y: p.y - 50 }, p), width: 160, height: 100 };
      if (isConnector(element)) setConnectorRoute(element, [{ x: element.x, y: element.y }, { x: element.x + element.width, y: element.y + element.height }]);
      else if (s.tool === 'freedraw') element.points = [[0, 0], [160, 100]];
      s.elements.push(element); s.selected = new Set([element.id]); if (!s.locked) s.tool = 'selection'; this.commit();
    } else if (group && selected.every(element => selectionGroup(element, s.editingGroup) === group)) this.objects.enterGroup(selected[0].id);
    else if (s.selected.size === 1) {
      const element = selected[0];
      if (!element) return;
      if (element.type === 'frame') this.editFrameName(element.id);
      else if (isTable(element)) { this.tables.select(element, { row: 0, column: 0 }); this.canvas.focus(); }
      else if (element.type === 'text' || textContainer(element)) this.text.edit(p, element);
    }
  }
}
