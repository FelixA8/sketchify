import { bindFormula, FORMULA_NAME_GAP, FORMULA_NAME_INSET, FORMULA_NAME_SIZE, isNumberBlock, type NumberBlock } from './formulas';
import { createBoundText } from './bound-text';
import { createElement, rotatePoint, uid, unrotatedBounds } from './scene';
import { layout } from './text';
import type { Element, Point, TextContext } from './types';
import { cellBox, covered, gridSegments, indexOfKey, isTable, tableWorldPoint, type Table } from './table';

export function createFormulaRectangle(point: Point, name: string, input: string, format?: 'usd'): NumberBlock {
  return {
    ...createElement('rectangle', point.x, point.y, { fontFamily: 2, roughness: 0, strokeWidth: 1, backgroundColor: '#f3f1ff', fillStyle: 'solid' }),
    type: 'rectangle', width: 184, height: 88, roundness: { type: 3, value: 8 },
    numberBlock: { name, input, references: [], ...(format ? { format } : {}) },
  };
}

export function formulaNameArtwork(block: NumberBlock, ctx: TextContext, dark = false): Element {
  const box = unrotatedBounds(block), center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const text: Element = {
    ...block, type: 'text', text: block.numberBlock.name, textSpans: [], fontSize: FORMULA_NAME_SIZE, fontFamily: 1,
    x: box.x + FORMULA_NAME_INSET, y: box.y - FORMULA_NAME_GAP, width: 0, height: 0, backgroundColor: 'transparent',
    roundness: null, points: [], name: undefined, link: null, boundElements: null, textAlign: 'left', strokeColor: dark ? '#b0afbd' : '#62626f',
  };
  delete text.numberBlock;
  const originalFont = ctx.font, dimensions = layout(text, ctx);
  ctx.font = originalFont;
  text.width = dimensions.width; text.height = dimensions.contentHeight; text.y -= text.height;
  if (block.angle) {
    const middle = rotatePoint({ x: text.x + text.width / 2, y: text.y + text.height / 2 }, center, block.angle);
    text.x = middle.x - text.width / 2; text.y = middle.y - text.height / 2;
  }
  return text;
}

/** Plain lines, fills and texts for formats that have no table element. */
export function flattenTables(elements: Element[]): Element[] {
  if (!elements.some(isTable)) return elements;
  const groups = new Map<string, string>();
  const flattened = elements.flatMap(element => {
    if (!isTable(element)) return [element];
    const groupId = uid();
    groups.set(element.id, groupId);
    return tableParts(element, groupId);
  });
  return flattened.map(element => {
    const groupId = element.type === 'text' && element.containerId ? groups.get(element.containerId) : undefined;
    return groupId ? { ...element, containerId: null, cell: undefined, textWidth: element.textWidth, groupIds: [groupId, ...element.groupIds] } : element;
  });
}

function tableParts(table: Table, groupId: string): Element[] {
  const data = table.table, groupIds = [groupId, ...table.groupIds];
  const style = { roughness: table.roughness, strokeWidth: table.strokeWidth, strokeStyle: table.strokeStyle, opacity: table.opacity, seed: table.seed };
  const fill = (x: number, y: number, width: number, height: number, color: string): Element => {
    const center = tableWorldPoint(table, { x: x + width / 2, y: y + height / 2 });
    return { ...createElement('rectangle', center.x - width / 2, center.y - height / 2, style), width, height, angle: table.angle, strokeColor: 'transparent', backgroundColor: color, fillStyle: table.fillStyle, frameId: table.frameId, groupIds };
  };
  const fills = table.backgroundColor === 'transparent' ? [] : [fill(0, 0, table.width, table.height, table.backgroundColor)];
  for (const [key, color] of Object.entries(data.fills)) {
    const position = indexOfKey(data, key);
    if (!position || covered(data, position.row, position.column)) continue;
    const box = cellBox(data, position.row, position.column);
    fills.push(fill(box.x, box.y, box.width, box.height, color));
  }
  const lines = gridSegments(data).map(([x1, y1, x2, y2]) => {
    const from = tableWorldPoint(table, { x: x1, y: y1 }), to = tableWorldPoint(table, { x: x2, y: y2 });
    return { ...createElement('line', from.x, from.y, style), width: to.x - from.x, height: to.y - from.y, points: [[0, 0], [to.x - from.x, to.y - from.y]], strokeColor: table.strokeColor, frameId: table.frameId, groupIds };
  });
  return [...fills, ...lines];
}

export function flattenNumberBlocks(elements: Element[], ctx: TextContext, group = false, dark = false): Element[] {
  const rectangles = elements.filter(block => block.type === 'rectangle' && isNumberBlock(block));
  if (!rectangles.length && !elements.some(element => isNumberBlock(element) || element.formulaText || element.cell)) return elements;
  const groups = new Map(group ? rectangles.map(block => [block.id, uid()]) : []);
  return elements.flatMap(original => {
    const element = original.formulaText || original.cell ? { ...original } : original;
    if (original.formulaText) delete element.formulaText;
    if (original.cell) delete element.cell;
    const bodyGroup = element.type === 'text' && element.containerId ? groups.get(element.containerId) : undefined;
    if (!isNumberBlock(element)) {
      return [bodyGroup ? { ...element, containerId: null, groupIds: [bodyGroup, ...element.groupIds] } : element];
    }
    const shape = { ...element };
    delete (shape as Element).numberBlock;
    if (element.type === 'text') return [shape];
    const name = formulaNameArtwork(element, ctx, dark), groupId = groups.get(element.id);
    if (groupId) {
      if (Array.isArray(shape.boundElements)) shape.boundElements = shape.boundElements.filter(bound => bound.type !== 'text');
      name.id = uid();
      name.groupIds = shape.groupIds = [groupId, ...element.groupIds];
    }
    return [shape, name];
  });
}

// Resolves references between the given blocks and returns their editable value labels.
export function bindNumberBlocks(blocks: NumberBlock[]): Element[] {
  return blocks.map(block => {
    block.numberBlock.inline = true;
    block.numberBlock.references = bindFormula(block.numberBlock.input, blocks);
    return createBoundText(block, block.numberBlock.input, { fontSize: 26, fontFamily: 2 });
  });
}
