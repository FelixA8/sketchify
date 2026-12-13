import { generateElementShape, RoughGenerator, applyDarkModeFilter } from '../vendor/excalidraw-renderer.js';
import { unrotatedBounds } from './scene';
import type { Element, RenderPath } from './types';
import { NOTE_BACKGROUND, notePath } from './notes';
import { gridSegments, isTable, mergeRanges, cellBox, covered, indexOfKey, type Table } from './table';
const generator = new RoughGenerator();
const cache = new WeakMap<Element, { signature: string; paths: RenderPath[] }>();

function generateShape(element: Element, dark = false, canvasBackgroundColor = '#ffffff') {
  if (element.type === 'text' || element.type === 'image' || element.type === 'stickynote' || element.type === 'table') return null;
  const box = unrotatedBounds(element);
  const normalized = { ...element, type: element.type === 'frame' ? 'rectangle' : element.type, width: box.width, height: box.height, simulatePressure: element.simulatePressure ?? true, pressures: element.pressures || [], roundness: element.roundness || null };
  if (['line', 'arrow'].includes(element.type) && element.points.length < 2) return [];
  if (element.type === 'arrow' && element.points.every(p => p[0] === element.points[0][0] && p[1] === element.points[0][1])) return [];
  return generateElementShape(normalized, generator, { isExporting: false, canvasBackgroundColor, embedsValidationStatus: null, theme: dark ? 'dark' : 'light' });
}

// Fills and grid lines, drawn with the same rough strokes as shapes so sloppiness applies.
function tableShapes(element: Table, dark: boolean) {
  const data = element.table, color = (value: string) => applyDarkModeFilter(value, dark);
  const base = { roughness: element.roughness, bowing: 1, preserveVertices: true, disableMultiStroke: element.roughness === 0, disableMultiStrokeFill: element.roughness === 0 };
  const fill = (x: number, y: number, width: number, height: number, value: string, seed: number) => generator.rectangle(x, y, width, height, {
    ...base, seed, fill: color(value), fillStyle: element.fillStyle, stroke: 'none', strokeWidth: element.strokeWidth, fillWeight: element.strokeWidth / 2, hachureGap: element.strokeWidth * 4,
  });
  const shapes = element.backgroundColor === 'transparent' ? [] : [fill(0, 0, element.width, element.height, element.backgroundColor, element.seed)];
  for (const [index, [key, value]] of Object.entries(data.fills).entries()) {
    const position = indexOfKey(data, key);
    if (!position || covered(data, position.row, position.column) || value === 'transparent') continue;
    const box = cellBox(data, position.row, position.column);
    shapes.push(fill(box.x, box.y, box.width, box.height, value, element.seed + index + 1));
  }
  const dash = element.strokeStyle === 'dashed' ? [8, 8 + element.strokeWidth] : element.strokeStyle === 'dotted' ? [1.5, 6 + element.strokeWidth] : undefined;
  if (element.strokeColor !== 'transparent') for (const [index, [x1, y1, x2, y2]] of gridSegments(data).entries()) {
    shapes.push(generator.line(x1, y1, x2, y2, { ...base, seed: element.seed + index + 1, stroke: color(element.strokeColor), strokeWidth: element.strokeWidth, strokeLineDash: dash }));
  }
  return shapes;
}

function renderPaths(element: Element, dark = false, canvasBackgroundColor = '#ffffff'): RenderPath[] {
  if (element.type === 'stickynote') {
    const box = unrotatedBounds(element);
    return [{ d: notePath(box.width, box.height), fill: applyDarkModeFilter(element.backgroundColor === 'transparent' ? NOTE_BACKGROUND : element.backgroundColor, dark), stroke: 'none', strokeWidth: 0, dash: [], fillRule: 'nonzero' }];
  }
  const signature = JSON.stringify([element.type, element.width, element.height, element.points, element.seed, element.roughness, element.strokeWidth, element.strokeStyle, element.strokeColor, element.backgroundColor, element.fillStyle, element.roundness, element.startArrowhead, element.endArrowhead, element.elbowed, element.pressures, element.simulatePressure, element.strokeOptions, dark, canvasBackgroundColor, element.table && [element.table.columns, element.table.rows, element.table.fills, mergeRanges(element.table)]]);
  const cached = cache.get(element);
  if (cached?.signature === signature) return cached.paths;
  const shape = isTable(element) ? tableShapes(element, dark) : generateShape(element, dark, canvasBackgroundColor);
  const shapes = shape ? Array.isArray(shape) ? shape : [shape] : [];
  const paths: RenderPath[] = shapes.flatMap((drawable): RenderPath[] => {
    if (typeof drawable === 'string') return [{ d: drawable, fill: applyDarkModeFilter(element.strokeColor, dark), stroke: 'none', strokeWidth: 0, dash: [], fillRule: 'nonzero' }];
    return generator.toPaths(drawable).map((path, index) => ({
      ...path,
      dash: drawable.sets[index].type === 'path' ? drawable.options.strokeLineDash || [] : drawable.options.fillLineDash || [],
      fillRule: ['curve', 'polygon', 'path'].includes(drawable.shape) ? 'evenodd' : 'nonzero',
    }));
  });
  cache.set(element, { signature, paths });
  return paths;
}

export { generateShape, renderPaths };
