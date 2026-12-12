import { bindFormula, FORMULA_NAME_GAP, FORMULA_NAME_INSET, FORMULA_NAME_SIZE, isNumberBlock, type NumberBlock } from './formulas';
import { createBoundText } from './bound-text';
import { createElement, rotatePoint, uid, unrotatedBounds } from './scene';
import { layout } from './text';
import type { Element, Point, TextContext } from './types';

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

export function flattenNumberBlocks(elements: Element[], ctx: TextContext, group = false, dark = false): Element[] {
  const rectangles = elements.filter(block => block.type === 'rectangle' && isNumberBlock(block));
  if (!rectangles.length && !elements.some(element => isNumberBlock(element) || element.formulaText)) return elements;
  const groups = new Map(group ? rectangles.map(block => [block.id, uid()]) : []);
  return elements.flatMap(original => {
    const element = original.formulaText ? { ...original } : original;
    if (original.formulaText) delete element.formulaText;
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

export function funnelForecast(): Element[] {
  const blocks = [
    createFormulaRectangle({ x: 248, y: 0 }, 'visitors', '10000'),
    createFormulaRectangle({ x: 0, y: 124 }, 'signup_rate', '3%'),
    createFormulaRectangle({ x: 248, y: 124 }, 'signups', '=visitors*signup_rate'),
    createFormulaRectangle({ x: 0, y: 248 }, 'signup_to_paid_rate', '10%'),
    createFormulaRectangle({ x: 248, y: 248 }, 'paying_customers', '=signups*signup_to_paid_rate'),
    createFormulaRectangle({ x: 0, y: 372 }, 'revenue_per_customer', '25', 'usd'),
    createFormulaRectangle({ x: 248, y: 372 }, 'new_monthly_revenue', '=paying_customers*revenue_per_customer', 'usd'),
  ];
  const bodies = bindNumberBlocks(blocks);
  const arrows = [[0, 2], [1, 2], [2, 4], [3, 4], [4, 6], [5, 6]].map(([start, end]) => {
    const from = blocks[start], to = blocks[end], horizontal = from.y === to.y;
    const verticalAnchor = .94;
    const x = from.x + from.width * (horizontal ? 1 : verticalAnchor), y = from.y + from.height * (horizontal ? .5 : 1);
    const arrow = createElement('arrow', x, y, { roughness: 0, strokeWidth: 1 });
    arrow.width = horizontal ? to.x - x : 0;
    arrow.height = horizontal ? 0 : to.y - y;
    arrow.points = [[0, 0], [arrow.width, arrow.height]];
    arrow.endArrowhead = 'arrow';
    arrow.startBinding = { elementId: from.id, focus: 0, gap: 5, fixedPoint: horizontal ? [1, .5] : [verticalAnchor, 1] };
    arrow.endBinding = { elementId: to.id, focus: 0, gap: 5, fixedPoint: horizontal ? [0, .5] : [verticalAnchor, 0] };
    return arrow;
  });
  return [...arrows, ...blocks, ...bodies];
}
