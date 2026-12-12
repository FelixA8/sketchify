import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { socialImageSize } from '../../../site-metadata';
import { getUseCaseImageName, useCases } from '../../../use-cases';
import { HabitGrid } from '../../HabitGrid';

export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return useCases.map(({ slug }) => ({ image: getUseCaseImageName(slug) }));
}

function readPublicFile(path: string) {
  return readFile(join(process.cwd(), 'public', path));
}

export async function GET(_request: Request, { params }: { params: Promise<{ image: string }> }) {
  const { image } = await params;
  const useCase = useCases.find(({ slug }) => image === getUseCaseImageName(slug));
  if (!useCase) return new Response('Not found', { status: 404 });

  const { preview, heading, socialSummary } = useCase;
  const [font, logo, artwork] = await Promise.all([
    readPublicFile('fonts/patrick-hand/PatrickHand-Regular.ttf'),
    readPublicFile('sketchify-mark.png'),
    preview.image ? readPublicFile(preview.image.path) : null,
  ]);
  const ink = '#263d5b';

  /* ImageResponse rasterizes img tags directly. */
  /* eslint-disable @next/next/no-img-element */
  return new ImageResponse(
    <div style={{
      display: 'flex', width: '100%', height: '100%', padding: '56px 58px',
      background: '#edf8ff', color: ink, fontFamily: 'Patrick Hand', gap: 38, alignItems: 'center',
    }}>
      <div style={{ display: 'flex', flexDirection: 'column', width: 485, flexShrink: 0, gap: 22 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 36 }}>
          <img width={45} height={45} src={`data:image/png;base64,${logo.toString('base64')}`} alt="" />
          Sketchify
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', fontSize: 70, lineHeight: 1 }}>
          <div style={{ display: 'flex' }}>{heading[0]}</div>
          <div style={{ display: 'flex', alignSelf: 'flex-start', borderBottom: '6px solid #6ac9eb', paddingBottom: 6 }}>
            {heading[1]}
          </div>
        </div>
        <div style={{ display: 'flex', fontSize: 32, color: '#4d6178', maxWidth: 385, lineHeight: 1.16 }}>
          {socialSummary}
        </div>
      </div>

      <div style={{
        display: 'flex', flexDirection: 'column', width: 561, height: 450, overflow: 'hidden',
        border: `2px solid ${ink}`, borderRadius: 20, background: '#fafaff', boxShadow: '8px 9px #c5e8f8',
      }}>
        <div style={{
          display: 'flex', flexShrink: 0, alignItems: 'center', height: 62, paddingLeft: 22,
          fontSize: 28, background: '#e4def9', borderBottom: `2px solid ${ink}`,
        }}>
          {preview.title}
        </div>
        <div style={{ display: 'flex', flex: 1, justifyContent: 'center', alignItems: 'center', padding: '20px 24px', fontSize: 26 }}>
          {artwork ? (
            <img width={510} height={342} style={{ objectFit: 'contain' }}
              src={`data:image/png;base64,${artwork.toString('base64')}`} alt="" />
          ) : <HabitGrid />}
        </div>
      </div>
    </div>,
    { ...socialImageSize, fonts: [{ name: 'Patrick Hand', data: font, weight: 400 }] },
  );
  /* eslint-enable @next/next/no-img-element */
}
