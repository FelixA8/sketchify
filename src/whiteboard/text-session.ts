import { bounds, createElement, safeTextLink } from '../scene';
import { TextEditor } from '../text-editor';
import { font, layout, markRange, rangeMarks, replaceRange } from '../text';
import type { Element, Mark, Point } from '../types';
import type { Controller } from './controller';
import { snapshot, type FormulaEditData, type State } from './store';
import { ink, selectionHandles } from './canvas';
import { fitBoundText, fitTable, textContainer } from '../bound-text';
import { cellId, isCellText, isTable, keyAt, ownerCell, cellAt, type CellIndex, type Table } from '../table';
import { layerModel } from './layers';
import { workbook } from './project';
import { changedFormulaText, editFormula, formulaOwner, replaceFormulaText, type ResultFormat } from '../formulas';
import { bindFormulaText, editFormulaText, inlineFormulas, singleFormulaRange } from '../formula-text';
import { formulaSuggestions, replaceDisplayedText } from './number-session';

export function selectedText(s: State) {
  if (s.editing || s.selected.size !== 1 || s.gesture || s.preferences.zenMode || s.dialog) return;
  const element = s.elements.find(element => s.selected.has(element.id));
  if (element?.type !== 'text' || !element.text.length) return;
  const { hidden, locked } = layerModel(s.elements, s.layers);
  if (!hidden.has(element.id) && !locked.has(element.id)) return element;
}

export const wholeTextMarks = (element: Element) => rangeMarks(element.text, element.textSpans, 0, element.text.length);

export class TextSession {
  readonly editor: TextEditor;
  private formulaVersions = new WeakMap<object, FormulaEditData>();
  private baselineOffsets = new Map<string, number>();
  constructor(readonly app: Controller) {
    this.editor = new TextEditor(app.get('text-editor'), () => app.run(() => this.sync()), () => app.run(() => this.formatting()), () => app.run(() => this.openLink()));
  }
  dispose() { this.editor.dispose(); }
  refreshFontMetrics() { this.baselineOffsets.clear(); this.resize(); }
  edit(p: Point, existing?: Element) {
    if (existing && this.app.isLocked(existing)) return;
    const table = this.app.tables.owner(existing);
    if (table) return this.editCell(table, cellAt(table, p));
    this.finish(); const a = this.app, s = a.state;
    const parent = existing && (textContainer(existing) ? existing : s.elements.find(element => element.id === existing.containerId));
    if (parent && a.isLocked(parent)) return;
    const label = existing && textContainer(existing) ? s.elements.find(element => element.type === 'text' && element.containerId === existing.id) : existing;
    if (label && a.isLocked(label)) return;
    const element = label ? snapshot(label) : parent ? createElement('text', p.x, p.y, snapshot(s.style)) : a.createDrawingElement('text', p);
    if (!label && parent?.frameId) element.frameId = parent.frameId;
    if (parent?.type === 'stickynote') Object.assign(element, { strokeColor: parent.strokeColor, opacity: parent.opacity, fontSize: parent.fontSize, fontFamily: parent.fontFamily, baseFontSize: parent.fontSize });
    if (parent && textContainer(parent)) Object.assign(element, { containerId: parent.id, textAlign: label?.textAlign ?? parent.textAlign ?? 'center', verticalAlign: label?.verticalAlign ?? parent.verticalAlign ?? 'middle' });
    const data = formulaOwner(element, s.elements).numberBlock;
    const template = element.formulaText && editFormulaText(element.formulaText, s.elements, workbook(s));
    const source = data && (data.input.startsWith('=') || data.format && data.input) ? editFormula(data.input, data.references, s.elements, undefined, workbook(s)) : undefined;
    const format = snapshot(data?.format);
    if (template) Object.assign(element, template.source);
    else if (source) replaceDisplayedText(element, source.input);
    const literalPrefix = !source?.input.startsWith('=') && element.text.startsWith('=') ? '=' : element.text.startsWith("'=") ? "'=" : undefined;
    s.editing = { id: element.id, element, fresh: !label, ...(parent && textContainer(parent) ? { container: snapshot(parent) } : {}),
      formulaData: { references: template?.references ?? source?.references ?? [], formats: template?.formats ?? [], format }, literalPrefix };
    s.selected.clear(); s.numberHint = null;
    a.get('text-editor').hidden = false; s.linkTarget = null;
    this.editor.load(element);
    const singleFormula = template && singleFormulaRange(element.text);
    if (singleFormula) this.editor.select(singleFormula.end - 1);
    this.updateFormula(); this.formulaVersions = new WeakMap(); this.rememberFormula();
    if (innerWidth > 760) s.panel = true;
    this.resize(); a.get('text-editor').focus({ preventScroll: true });
  }
  /** Opens a table cell. Formulas show their input with current cell addresses. */
  editCell(target: Table, index: CellIndex) {
    this.finish();
    const a = this.app, s = a.state, table = a.tables.table(target.id);
    if (!table || a.isLocked(table)) return;
    const position = ownerCell(table.table, index.row, index.column);
    const id = cellId(table.id, keyAt(table.table, position.row, position.column));
    const label = s.elements.find(element => element.id === id);
    const element = label ? snapshot(label) : createElement('text', table.x, table.y, a.tables.textStyle(table));
    if (!label) Object.assign(element, { id, containerId: table.id, verticalAlign: table.verticalAlign ?? 'middle', frameId: table.frameId, groupIds: snapshot(table.groupIds) });
    const data = element.cell, source = data && editFormula(data.input, data.references, s.elements, table.id, workbook(s));
    if (source) replaceDisplayedText(element, source.input);
    const literalPrefix = !source && element.text.startsWith('=') ? '=' : element.text.startsWith("'=") ? "'=" : undefined;
    s.editing = { id, element, fresh: !label, container: snapshot(table), formulaData: { references: source?.references ?? [], formats: [], format: snapshot(data?.format) }, literalPrefix };
    a.tables.select(table, position);
    s.selected.clear(); s.numberHint = null; s.tableHover = null; s.tableMenu = null;
    a.get('text-editor').hidden = false; s.linkTarget = null;
    this.editor.load(element);
    this.updateFormula(); this.formulaVersions = new WeakMap(); this.rememberFormula();
    if (innerWidth > 760) s.panel = true;
    this.resize(); a.get('text-editor').focus({ preventScroll: true });
  }
  // Rows grow while typing, always measured from the sizes the edit started with.
  private fitEditingCell(display: Element, singleLine: boolean) {
    const a = this.app, s = a.state, editing = s.editing!, table = a.tables.table(editing.container!.id)!;
    const original = editing.container!;
    Object.assign(table, { x: original.x, y: original.y, width: original.width, height: original.height });
    table.table.rows = snapshot(original.table!.rows);
    const others = s.elements.filter(element => element.containerId === table.id && element.id !== editing.id && isCellText(element));
    // A formula is edited on one line, so its source does not stretch the row.
    const line = singleLine ? { ...display, text: '=', textSpans: [] } : display;
    fitTable(table, [...others, line], a.ctx);
    if (singleLine) Object.assign(display, { x: line.x, y: line.y, width: line.width, height: line.height, angle: line.angle, textWidth: line.textWidth });
  }
  // Editing a label settles its shape on the grid; opening and closing it unchanged does not.
  private gridFit(element: Element) {
    const s = this.app.state;
    if (!s.grid) return undefined;
    return element.text !== (s.elements.find(item => item.id === element.id)?.text ?? '') ? 'all' : 'grown';
  }
  resize() {
    const a = this.app, s = a.state, editing = s.editing; if (!editing) return;
    const editor = a.get('text-editor'), { element, formula } = editing;
    Object.assign(element, this.editor.model);
    const singleLine = !!formula && !formula.inline || !!singleFormulaRange(element.text);
    const hasFormula = singleLine || inlineFormulas(element.text).length > 0;
    const display = hasFormula ? { ...element } : element;
    if (editing.container && isTable(editing.container)) this.fitEditingCell(display, singleLine);
    else if (editing.container) {
      const parent = s.elements.find(parent => parent.id === element.containerId)!;
      if (parent.type !== 'stickynote') editing.container = snapshot(parent);
      const container = hasFormula ? snapshot(editing.container) : editing.container;
      if (singleLine) {
        // Position a single editable line without resizing the shape for the source expression.
        const line = { ...display, text: '=', textSpans: [] };
        fitBoundText(line, container, a.ctx, this.gridFit(element));
        Object.assign(display, { x: line.x, y: line.y, width: line.width, height: line.height, angle: line.angle, textWidth: line.textWidth });
      } else fitBoundText(display, container, a.ctx, this.gridFit(element));
      if (!hasFormula && parent.type === 'rectangle') Object.assign(container, { textAlign: element.textAlign, verticalAlign: element.verticalAlign });
    } else if (display.angle) a.measure(display);
    const editorX = display.x * s.zoom + s.pan.x;
    const left = hasFormula ? Math.min(editorX, a.width - 48) : editorX;
    const availableWidth = Math.max(8, a.width - Math.max(0, left) - 8);
    let measured = layout(singleLine ? { ...display, textWidth: undefined } : display, a.ctx);
    if (hasFormula && !singleLine && measured.width * s.zoom > availableWidth) {
      display.textWidth = availableWidth / s.zoom;
      measured = layout(display, a.ctx);
    }
    const textWidth = Math.ceil(measured.width * s.zoom);
    const originalWidth = (display.textWidth ?? 0) * s.zoom;
    const width = singleLine ? Math.min(Math.max(originalWidth, textWidth + 2), availableWidth)
      : display.textWidth ? measured.width * s.zoom : textWidth;
    editor.toggleAttribute('data-single-line-formula', singleLine);
    editor.toggleAttribute('data-formula-extended', singleLine && originalWidth > 0 && width > originalWidth);
    editor.style.left = `${left}px`;
    editor.style.top = `${display.y * s.zoom + s.pan.y}px`;
    const editorFont = font({ ...display, fontSize: display.fontSize * s.zoom });
    editor.style.font = editorFont; editor.style.lineHeight = '1.25';
    editor.style.whiteSpace = display.textWidth && !singleLine ? 'pre-wrap' : 'pre'; editor.style.overflowWrap = 'anywhere';
    editor.style.textAlign = singleLine && textWidth >= width ? 'left' : display.textAlign ?? 'left';
    const baselineOffset = this.baselineOffset(editor, editorFont);
    editor.style.transformOrigin = `${display.width * s.zoom / 2}px ${display.height * s.zoom / 2}px`;
    editor.style.transform = `${display.angle ? `rotate(${display.angle}rad) ` : ''}translateY(${baselineOffset}px)`;
    editor.style.setProperty('--text-baseline-offset', `${baselineOffset}px`);
    editor.style.color = ink(s, display.strokeColor); editor.style.opacity = String(display.opacity / 100);
    editor.style.setProperty('--text-link', s.theme === 'dark' ? '#74c0fc' : '#1971c2');
    editor.style.setProperty('--text-content-height', `${measured.contentHeight * s.zoom}px`);
    editor.style.width = `${Math.max(1, width)}px`;
    editor.style.height = `${Math.ceil(measured.height * s.zoom)}px`;
    if (singleLine) this.revealFormulaCaret(editor);
    else editor.scrollLeft = 0;
    if (formula) this.positionFormulaSuggestions();
    else { s.marks = this.editor.activeMarks(); this.positionFormatting(); }
  }
  private revealFormulaCaret(editor: HTMLElement) {
    const selection = document.getSelection(), node = selection?.focusNode;
    if (editor.scrollWidth <= editor.clientWidth || !node || !editor.contains(node)) return;
    const caret = document.createRange();
    caret.setStart(node, selection.focusOffset);
    const point = caret.getBoundingClientRect(), box = editor.getBoundingClientRect();
    if (point.right > box.right - 4) editor.scrollLeft += point.right - box.right + 4;
    else if (point.left < box.left) editor.scrollLeft += point.left - box.left;
  }
  positionFormulaSuggestions() {
    const a = this.app, panel = a.get('formula-suggestions');
    if (panel.hidden) return;
    const editor = a.get('text-editor').getBoundingClientRect();
    const viewport = window.visualViewport;
    const left = (viewport?.offsetLeft ?? 0) + 10, top = (viewport?.offsetTop ?? 0) + 10;
    const width = Math.max(0, (viewport?.width ?? a.width) - 20);
    const viewportBottom = top + (viewport?.height ?? a.height) - 10;
    const toolbarTop = a.width <= 760 && !a.state.preferences.zenMode ? a.get('toolbar').getBoundingClientRect().top : viewportBottom;
    const bottom = Math.max(top, Math.min(viewportBottom, toolbarTop) - 10);
    panel.style.maxWidth = `${width}px`;
    const above = Math.max(top, Math.min(bottom, editor.top - 5));
    const below = Math.max(top, Math.min(bottom, editor.bottom + 5));
    const height = panel.scrollHeight + panel.offsetHeight - panel.clientHeight;
    const openBelow = bottom - below >= height || bottom - below >= above - top;
    const available = openBelow ? bottom - below : above - top;
    panel.style.left = `${Math.max(left, Math.min(editor.left, left + width - panel.offsetWidth))}px`;
    panel.style.maxHeight = `${available}px`;
    panel.style.top = `${openBelow ? below : above - Math.min(height, available)}px`;
  }
  private baselineOffset(editor: HTMLElement, canvasFont: string) {
    const key = `${editor.style.font}/${editor.style.lineHeight}`;
    const cached = this.baselineOffsets.get(key); if (cached !== undefined) return cached;
    const probe = document.createElement('div'), marker = document.createElement('span');
    probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;white-space:pre;padding:0;border:0;margin:0;width:max-content';
    probe.style.font = editor.style.font; probe.style.lineHeight = editor.style.lineHeight;
    marker.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
    probe.append('M', marker); this.app.root.append(probe);
    const baseline = marker.getBoundingClientRect().top - probe.getBoundingClientRect().top;
    probe.remove();
    if (!baseline) return 0;
    // Match the canvas top baseline without moving the saved element or changing line spacing.
    const ctx = this.app.ctx; ctx.save(); ctx.font = canvasFont;
    ctx.textBaseline = 'alphabetic'; const ascent = ctx.measureText('M').actualBoundingBoxAscent;
    ctx.textBaseline = 'top'; const topAscent = ctx.measureText('M').actualBoundingBoxAscent;
    ctx.restore();
    const offset = ascent - topAscent - baseline;
    this.baselineOffsets.set(key, offset); return offset;
  }
  rememberFormula() {
    const data = this.app.state.editing?.formulaData, entry = this.editor.entries[this.editor.index];
    if (data && entry) this.formulaVersions.set(entry, snapshot(data));
  }
  sync() {
    const s = this.app.state, editing = s.editing;
    if (!editing) return;
    const value = this.editor.model.text;
    if (editing.literalPrefix && !value.startsWith(editing.literalPrefix)) delete editing.literalPrefix;
    const entry = this.editor.entries[this.editor.index], saved = entry && this.formulaVersions.get(entry);
    const change = changedFormulaText(editing.element.text, value, this.editor.changeRange);
    const { references, formats, format } = snapshot(editing.formulaData);
    editing.formulaData = saved ? snapshot(saved) : {
      references: replaceFormulaText(references, change.start, change.end, change.inserted),
      formats: replaceFormulaText(formats, change.start, change.end, change.inserted), format,
    };
    s.numberHint = null;
    Object.assign(editing.element, this.editor.model);
    this.updateFormula(true);
    this.rememberFormula();
    this.resize();
  }
  formatting() {
    const a = this.app, s = a.state; if (!s.editing) return;
    const wasActive = !!s.editing.formula;
    this.updateFormula();
    if (wasActive !== !!s.editing.formula) this.resize();
    else if (!s.editing.formula) { s.marks = this.editor.activeMarks(); this.positionFormatting(); }
  }
  private updateFormula(reset = false) {
    const s = this.app.state, editing = s.editing;
    if (!editing) return;
    const { text } = this.editor.model, { start, end } = this.editor.savedSelection;
    const standalone = text.startsWith('=') && !editing.literalPrefix;
    const inline = !standalone ? inlineFormulas(text).find(range => start >= range.start + 2 && end <= range.end - 1) : undefined;
    const previous = editing.formula;
    if (!standalone && !inline) { delete editing.formula; return; }
    if (!reset && previous?.start === start && previous.end === end && previous.inline?.start === inline?.start) return;
    editing.formula = { start, end, inline, active: -1 };
    s.linkTarget = null;
  }
  setResultFormat(format: ResultFormat) {
    const editing = this.app.state.editing, draft = editing?.formula;
    if (!editing || !draft) return;
    const data = editing.formulaData, inline = draft.inline;
    if (inline) {
      const formats = snapshot(data.formats).filter(entry => entry.start !== inline.start);
      data.formats = [...formats, { start: inline.start, end: inline.start + 2, format }];
    } else data.format = format;
    this.rememberFormula();
  }
  positionFormatting() {
    const a = this.app, s = a.state, element = s.editing?.element ?? selectedText(s);
    if (!element) return;
    const toolbar = a.get('text-formatting'), b = bounds(element);
    const x = b.x * s.zoom + s.pan.x, y = b.y * s.zoom + s.pan.y;
    const height = toolbar.offsetHeight || (s.linkTarget === element.id ? 260 : 54);
    const width = toolbar.offsetWidth || 272;
    const rotationHandle = s.editing ? undefined : selectionHandles(s).find(handle => handle.key === 'rotate');
    const rotationY = rotationHandle ? rotationHandle.y * s.zoom + s.pan.y : y;
    const gap = s.editing ? 8 : 14;
    const above = Math.min(y, rotationY) - height - gap;
    const below = Math.max(y + b.height * s.zoom, rotationY) + gap;
    const mobileToolbarTop = !s.editing && innerWidth <= 760 ? a.get('toolbar').getBoundingClientRect().top : 0;
    const bottom = (mobileToolbarTop || a.height) - 12;
    const top = s.editing ? (above >= 12 ? above : below) : (below + height <= bottom ? below : above);
    toolbar.style.left = `${Math.max(12, Math.min(x, a.width - width - 12))}px`;
    toolbar.style.top = `${Math.max(12, Math.min(top, bottom - height))}px`;
  }
  toggleMark(mark: Exclude<Mark, 'link'>) {
    const s = this.app.state;
    if (s.editing) { this.editor.toggle(mark); return; }
    const element = selectedText(s);
    if (element) this.formatWholeText(element, mark, !wholeTextMarks(element)[mark]);
  }
  private formatWholeText(element: Element, mark: Mark, value: string | boolean) {
    element.textSpans = markRange(element.text, element.textSpans, 0, element.text.length, mark, value);
    const source = element.formulaText?.source;
    if (source) source.textSpans = markRange(source.text, source.textSpans, 0, source.text.length, mark, value);
    this.app.measure(element);
    this.app.commit();
  }
  closeLink() {
    const a = this.app;
    a.state.linkTarget = null;
    if (!a.state.editing) { a.canvas.focus({ preventScroll: true }); return; }
    a.get('text-editor').focus({ preventScroll: true });
    this.editor.select(this.editor.savedSelection.start, this.editor.savedSelection.end); this.formatting();
  }
  openLink() {
    const a = this.app, s = a.state, element = s.editing?.element ?? selectedText(s);
    if (!element || s.editing?.formula) return;
    const marks = s.editing ? this.editor.activeMarks() : wholeTextMarks(element);
    const caret = this.editor.savedSelection;
    if (s.editing && caret.start === caret.end && marks.link) {
      const spans = this.editor.model.textSpans.filter(span => span.link === marks.link);
      const containing = spans.findIndex(span => span.start <= caret.start && span.end >= caret.start);
      if (containing >= 0) {
        let first = containing, last = containing;
        while (first > 0 && spans[first - 1].end === spans[first].start) first--;
        while (last + 1 < spans.length && spans[last].end === spans[last + 1].start) last++;
        this.editor.select(spans[first].start, spans[last].end);
      }
    }
    s.linkURL = marks.link || ''; s.linkError = ''; s.linkTarget = element.id;
    const input = a.get<HTMLInputElement>('text-link-url');
    input.value = s.linkURL;
    input.focus({ preventScroll: true });
    this.formatting();
  }
  applyLink(remove = false) {
    const a = this.app, s = a.state, element = s.editing?.element ?? selectedText(s);
    if (!element || s.linkTarget !== element.id) return;
    const link = remove ? '' : safeTextLink(a.get<HTMLInputElement>('text-link-url').value);
    if (!remove && !link) { s.linkError = 'Enter a valid web or email link.'; a.get('text-link-url').focus(); return; }
    if (!s.editing) this.formatWholeText(element, 'link', link);
    else if (link && this.editor.savedSelection.start === this.editor.savedSelection.end) this.editor.insert(link, { ...this.editor.activeMarks(), link });
    else this.editor.apply('link', link);
    this.closeLink();
  }
  finish(cancel = false) {
    const a = this.app, s = a.state, editing = s.editing; if (!editing) return;
    // Materialize before removing the draft; editor callbacks may update the store again.
    const element = snapshot(editing.element), id = editing.id, fresh = editing.fresh, container = editing.container && snapshot(editing.container);
    s.editing = null; s.linkTarget = null; s.numberHint = null;
    a.get('text-editor').hidden = true; if (!s.locked) s.tool = 'selection';
    if (container && isTable(container)) { this.finishCell(cancel, snapshot(editing.formulaData), element, container, fresh, editing); return; }
    if (!cancel) {
      Object.assign(element, this.editor.model);
      const escapeEquals = !editing.literalPrefix && element.text.startsWith("'=");
      if (escapeEquals) Object.assign(element, replaceRange(element, 0, 1, ''));
      const data = snapshot(editing.formulaData);
      let { references, formats } = data;
      if (escapeEquals) {
        references = replaceFormulaText(references, 0, 1, 0);
        formats = replaceFormulaText(formats, 0, 1, 0);
      }
      const standalone = element.text.startsWith('=') && !editing.literalPrefix && !escapeEquals;
      const originalText = s.elements.find(item => item.id === id)?.text;
      const template = !standalone && (element.formulaText || originalText !== element.text)
        ? bindFormulaText({ text: element.text, textSpans: element.textSpans }, s.elements, references, formats, workbook(s)) : undefined;
      if (template) element.formulaText = template;
      else delete element.formulaText;
      a.numbers.applyInput(element, container, standalone ? references : undefined, editing.pickedNames, data.format);
      if (element.text.trim() || container && element.numberBlock) {
        if (container) {
          if (!standalone && !template && element.text.trim()) fitBoundText(element, container, a.ctx, this.gridFit(element));
          const parent = s.elements.find(parent => parent.id === container.id)!;
          Object.assign(parent, container);
          parent.boundElements = [...(Array.isArray(parent.boundElements) ? parent.boundElements.filter(bound => bound.id !== id) : []), { id, type: 'text' }];
        } else if (!standalone && !template) a.measure(element);
        if (fresh) s.elements.push(element);
        else {
          const existing = s.elements.find(e => e.id === id)!;
          if (!template) delete existing.formulaText;
          Object.assign(existing, element);
        }
        a.objects.select(container?.id ?? id);
      } else {
        s.elements = s.elements.filter(e => e.id !== id);
        const parent = s.elements.find(parent => parent.id === element.containerId);
        if (parent && Array.isArray(parent.boundElements)) parent.boundElements = parent.boundElements.filter(bound => bound.id !== id);
        if (parent) {
          if (container?.type === 'rectangle' && container.numberBlock) parent.numberBlock = container.numberBlock;
          if (container?.type === 'stickynote') Object.assign(parent, container);
          a.objects.select(parent.id);
        }
      }
      a.commit();
    } else if (container || !fresh) a.objects.select(container?.id ?? id);
  }
  private finishCell(cancel: boolean, data: FormulaEditData, element: Element, original: Table, fresh: boolean, editing: NonNullable<State['editing']>) {
    const a = this.app, s = a.state, table = a.tables.table(original.id);
    if (!table) return;
    const position = s.tableSelection?.focus;
    const select = () => {
      a.objects.select(table.id);
      if (position) s.tableSelection = { tableId: table.id, anchor: position, focus: position };
    };
    // Start from the sizes the edit opened with; committing grows the row again as needed.
    Object.assign(table, { x: original.x, y: original.y, width: original.width, height: original.height });
    table.table.rows = snapshot(original.table!.rows);
    if (cancel) { a.syncGeometry(); select(); return; }
    Object.assign(element, this.editor.model);
    const escapeEquals = !editing.literalPrefix && element.text.startsWith("'=");
    if (escapeEquals) Object.assign(element, replaceRange(element, 0, 1, ''));
    const standalone = element.text.startsWith('=') && !editing.literalPrefix && !escapeEquals;
    delete element.cell;
    if (standalone) {
      a.numbers.savePickedNames(data.references, editing.pickedNames, element.id);
      const input = element.text.trimEnd(), format = data.format && data.format !== 'usd' ? data.format : undefined;
      element.cell = { input, references: a.numbers.bind(input, table.id, data.references), ...(format ? { format } : {}) };
      s.projectId ??= crypto.randomUUID();
    }
    const current = a.tables.table(original.id)!;
    const bound = Array.isArray(current.boundElements) ? current.boundElements.filter(item => item.id !== element.id) : [];
    const index = s.elements.findIndex(item => item.id === element.id);
    if (element.text.trim()) {
      current.boundElements = [...bound, { id: element.id, type: 'text' }];
      if (index < 0) s.elements.push(element); else s.elements[index] = element;
    } else if (!fresh) {
      current.boundElements = bound;
      s.elements.splice(index, 1);
    }
    select();
    a.commit();
  }
  /** Finishes a cell and selects the next one, as Enter and Tab do in a spreadsheet. */
  private finishAndMove(move: () => void) {
    this.finish(); this.app.canvas.focus(); move();
  }
  private editingCell() { const container = this.app.state.editing?.container; return !!container && isTable(container); }
  private submitFormula(acceptSuggestion: boolean) {
    const a = this.app, active = a.state.editing?.formula?.active ?? -1;
    const suggestion = acceptSuggestion ? formulaSuggestions(a.state)[active] : undefined;
    if (suggestion) a.numbers.pick(suggestion);
    else if (this.editingCell()) this.finishAndMove(() => a.tables.move(1, 0));
    else { this.finish(); a.canvas.focus(); }
  }
  mount() {
    const a = this.app;
    a.listen(a.get('text-editor'), 'blur', event => { if (!(event.relatedTarget as HTMLElement | null)?.closest('#properties, #text-formatting, #formula-suggestions')) this.finish(); });
    a.listen(a.get('text-editor'), 'beforeinput', event => {
      if (event.isComposing || !a.state.editing) return;
      if (a.state.editing.formula && ['insertParagraph', 'insertLineBreak'].includes(event.inputType)) {
        event.preventDefault(); this.submitFormula(true); return;
      }
      if (this.editingCell() && event.inputType === 'insertParagraph') { event.preventDefault(); this.finishAndMove(() => a.tables.move(1, 0)); return; }
      if (event.inputType !== 'insertText') return;
      const { start, end } = this.editor.captureSelection(), { text } = this.editor.model;
      if (start !== end) return;
      const opening = event.data;
      if ((!text.startsWith('=') || a.state.editing.literalPrefix) && (opening === '=' && text[start - 1] === '[' || opening === '[=')) {
        event.preventDefault();
        this.editor.insert(opening + (text[start] === ']' ? '' : ']'), undefined, undefined, opening.length);
      } else if (event.data === ']' && text[start] === ']' && a.state.editing.formula?.inline) {
        event.preventDefault(); this.editor.select(start + 1); this.formatting();
      }
    }, { capture: true });
    a.listen(a.get('text-editor'), 'keydown', event => {
      if (event.isComposing || event.keyCode === 229) return;
      const formula = a.state.editing?.formula;
      if (event.key === 'Escape') { event.stopPropagation(); this.finish(true); a.canvas.focus(); return; }
      if (formula && ['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) {
        const suggestions = formulaSuggestions(a.state);
        if (suggestions.length && event.key !== 'Enter') {
          event.preventDefault();
          formula.active = event.key === 'ArrowDown' ? (formula.active + 1) % suggestions.length : (formula.active < 1 ? suggestions.length - 1 : formula.active - 1);
          return;
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          this.submitFormula(!event.ctrlKey && !event.metaKey);
          return;
        }
      }
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); this.finish(); a.canvas.focus(); }
      else if (this.editingCell() && event.key === 'Tab') { event.preventDefault(); event.stopPropagation(); this.finishAndMove(() => a.tables.advance(event.shiftKey ? -1 : 1)); }
      else if (this.editingCell() && event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.stopPropagation(); this.finishAndMove(() => a.tables.move(1, 0)); }
    });
    a.listen(a.get('text-formatting'), 'pointerdown', event => {
      if (a.state.editing && (event.target as HTMLElement).closest('button')) { event.preventDefault(); this.editor.captureSelection(); }
    });
    a.listen(a.get('text-formatting'), 'keydown', event => {
      if (!a.state.editing) return;
      event.stopPropagation(); if (event.isComposing) return;
      if (event.key === 'Escape') { event.preventDefault(); this.finish(true); a.canvas.focus(); }
      else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); this.finish(); a.canvas.focus(); }
    });
    a.listen(a.get('text-link-form'), 'keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); this.closeLink(); } });
    a.listen(document, 'pointerdown', event => {
      if (!a.state.editing && !(event.target as HTMLElement).closest('#text-formatting')) a.state.linkTarget = null;
    });
    a.listen(window, 'resize', () => a.state.editing ? this.resize() : this.positionFormatting());
    a.listen(a.root, 'scroll', () => this.positionFormulaSuggestions());
    if (window.visualViewport) {
      a.listen(window.visualViewport, 'resize', () => this.positionFormulaSuggestions());
      a.listen(window.visualViewport, 'scroll', () => this.positionFormulaSuggestions());
    }
    a.listen(a.get('properties'), 'pointerdown', event => { if (a.state.editing && (event.target as HTMLElement).closest('button')) event.preventDefault(); });
    a.listen(a.get('style-toggle'), 'pointerdown', event => { if (a.state.editing) event.preventDefault(); });
  }
}
