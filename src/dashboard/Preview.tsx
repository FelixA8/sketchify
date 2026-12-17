'use client';

import { useEffect, useRef } from 'react';
import { fontFamily } from '../fonts';
import { loadImages } from '../images';
import { flattenNumberBlocks } from '../number-blocks';
import { sceneBounds } from '../scene';
import { drawElement } from '../whiteboard/canvas';
import { exportBackground } from '../whiteboard/files';
import { visibleElements } from '../whiteboard/layers';
import type { Project } from '../whiteboard/project';
import { initialState } from '../whiteboard/store';

export default function Preview({ project }: { project: Project }) {
  const page = project.pages.find(item => item.id === project.activePageId) ?? project.pages[0];
  return <ScenePreview page={page} />;
}

export function ScenePreview({ page }: { page: Pick<Project['pages'][number], 'background' | 'elements' | 'layers'> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const background = exportBackground(page.background, false);

  useEffect(() => {
    const canvas = ref.current!;
    let active = true;
    async function paint() {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.resetTransform();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const elements = flattenNumberBlocks(visibleElements(page.elements, page.layers), ctx);
      if (!elements.length) return;
      const fonts = new Map<number, string>();
      for (const element of elements) if (element.type === 'text' && [1, 5].includes(element.fontFamily)) {
        fonts.set(element.fontFamily, (fonts.get(element.fontFamily) ?? '') + element.text);
      }
      await Promise.allSettled([loadImages(elements), ...Array.from(fonts, ([id, text]) =>
        document.fonts.load(`32px ${fontFamily(id)}`, text || 'a'))]);
      if (!active) return;
      const { width, height, x, y } = sceneBounds(elements);
      const scale = Math.min(canvas.width / (width + 48), canvas.height / (height + 48));
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.scale(scale, scale);
      ctx.translate(-x - width / 2, -y - height / 2);
      const state = initialState();
      state.background = background;
      for (const element of elements) drawElement(element, ctx, state, false);
    }
    const observer = new IntersectionObserver(entries => {
      if (!active || !entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      void paint().catch(() => {
        if (!active) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.resetTransform();
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#62626f';
        ctx.font = '26px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText('Preview unavailable', canvas.width / 2, canvas.height / 2);
      });
    }, { rootMargin: '200px' });
    observer.observe(canvas);
    return () => { active = false; observer.disconnect(); };
  }, [page, background]);

  return <canvas ref={ref} width={640} height={420} aria-hidden="true"
    style={{ display: 'block', width: '100%', height: '100%', objectFit: 'contain', background }} />;
}
