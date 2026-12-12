import { flattenNumberBlocks } from './number-blocks';
import { importScene } from './scene';
import type { Element, TextContext } from './types';
import { visibleElements } from './whiteboard/layers';
import type { CanvasPage } from './whiteboard/project';

export interface SharedPage { name: string; background: string; elements: Element[] }
export interface SharedDrawing { type: 'sketchify-share'; version: 1; name: string; pages: SharedPage[] }

/** Only what a viewer can see leaves the device: no hidden layers or formula sources. */
export function sharePayload(name: string, pages: CanvasPage[], ctx: TextContext): SharedDrawing {
  return {
    type: 'sketchify-share', version: 1, name,
    pages: pages.map(page => ({
      name: page.name, background: page.background,
      elements: flattenNumberBlocks(visibleElements(page.elements, page.layers), ctx).map(element => {
        const shared = { ...element };
        delete shared.link; delete shared.locked;
        return shared;
      }),
    })),
  };
}

/** Anyone can upload a share, so treat its contents as untrusted. */
export function readShare(raw: unknown): SharedDrawing {
  const data = raw as Partial<SharedDrawing> | null;
  if (data?.type !== 'sketchify-share' || data.version !== 1 || !Array.isArray(data.pages) || !data.pages.length) throw new Error('Unsupported shared drawing.');
  return {
    type: 'sketchify-share', version: 1,
    name: typeof data.name === 'string' ? data.name.slice(0, 100) : 'Shared drawing',
    pages: data.pages.map((page, index) => ({
      name: typeof page?.name === 'string' ? page.name.slice(0, 100) : `Page ${index + 1}`,
      background: typeof page?.background === 'string' && /^#[\da-f]{6}$/i.test(page.background) ? page.background : '#ffffff',
      elements: importScene({ elements: page?.elements }).elements,
    })),
  };
}
