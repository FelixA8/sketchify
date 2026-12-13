import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { pageMetadata } from '../../site-metadata';
import { useCases, getUseCaseImageName, getUseCasePath, getUseCaseTitle } from '../../use-cases';
import { HabitGrid } from '../HabitGrid';
import styles from '../landing.module.css';

interface UseCasePageProps {
  params: Promise<{ slug: string }>;
}

export const dynamicParams = false;

export function generateStaticParams() {
  return useCases.map(({ slug }) => ({ slug }));
}

async function getUseCase(params: UseCasePageProps['params']) {
  const { slug } = await params;
  const useCase = useCases.find(entry => entry.slug === slug);
  if (!useCase) notFound();
  return useCase;
}

export async function generateMetadata({ params }: UseCasePageProps): Promise<Metadata> {
  const useCase = await getUseCase(params);
  const title = getUseCaseTitle(useCase);
  return pageMetadata({
    title: `${title} | Sketchify`,
    description: useCase.description,
    path: getUseCasePath(useCase.slug),
    image: { url: `/og/${getUseCaseImageName(useCase.slug)}`, alt: `${title} in Sketchify. ${useCase.preview.alt}.` },
  });
}

export default async function Page({ params }: UseCasePageProps) {
  const useCase = await getUseCase(params);
  const { heading, preview, steps, action } = useCase;

  return (
    <div className={styles.site}>
      <header className={`${styles.shell} ${styles.header}`}>
        <Link className={styles.brand} href="/">
          <Image src="/sketchify-mark.png" alt="" width={37} height={37} unoptimized />
          Sketchify
        </Link>
        <nav className={styles.nav} aria-label="Main navigation">
          <Link href="/">Home</Link>
          <Link href="/templates">Templates</Link>
          <Link href="/docs">Docs</Link>
        </nav>
        <Link href="/app" prefetch={false} className={styles.headerButton}>Open whiteboard</Link>
      </header>

      <main>
        <section className={`${styles.shell} ${styles.hero}`} aria-labelledby="page-title">
          <div className={styles.intro}>
            <h1 id="page-title">{heading[0]} <span>{heading[1]}</span></h1>
            <p>{useCase.intro}</p>
            <div className={styles.heroAction}>
              <a className={styles.primaryButton} href={action.href}>{action.label}</a>
              <span>No account needed</span>
            </div>
          </div>
          <figure className={`${styles.board} ${styles.useCaseBoard}`}>
            <figcaption className={styles.boardHeader}>{preview.title}</figcaption>
            {preview.image ? (
              <Image src={preview.image.path} alt={preview.alt}
                width={preview.image.width} height={preview.image.height} loading="eager" unoptimized />
            ) : (
              <div className={styles.habitGrid} role="img" aria-label={preview.alt}>
                <HabitGrid />
              </div>
            )}
          </figure>
        </section>

        <section className={`${styles.shell} ${styles.tools}`} aria-labelledby="steps-title">
          <h2 id="steps-title">{useCase.stepsTitle}</h2>
          <ol className={`${styles.toolsList} ${styles.useCaseSteps}`}>
            {steps.map(({ title, detail }) => (
              <li key={title}>
                <h3>{title}</h3>
                <p>{detail}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className={`${styles.shell} ${styles.useCaseFooter}`}>
        <nav aria-label="More ways to use Sketchify">
          {useCases.filter(({ slug }) => slug !== useCase.slug).map(entry => (
            <Link key={entry.slug} href={getUseCasePath(entry.slug)}>{getUseCaseTitle(entry)}</Link>
          ))}
          <Link href="/templates">Browse templates</Link>
        </nav>
      </footer>
    </div>
  );
}
