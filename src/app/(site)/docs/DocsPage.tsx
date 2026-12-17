import Image from 'next/image';
import Link from 'next/link';
import { pageMetadata } from '../../site-metadata';
import { guideContent } from './guide-content';
import { docsPath, docsTopics, topicGroups, type TopicId } from './topics';
import styles from './docs.module.css';

export function docsMetadata(id: TopicId) {
  const topic = docsTopics.find(entry => entry.id === id)!;
  return pageMetadata({
    title: id ? topic.title + ' | Sketchify Docs' : 'Documentation | Sketchify',
    description: topic.description,
    path: docsPath(id),
    image: { url: '/examples/launch-plan-social.png', alt: 'A launch flowchart drawn in Sketchify' },
  });
}

function TopicLinks({ active }: { active: TopicId }) {
  return <nav aria-label="Documentation topics" className={styles.topicLinks}>
    {topicGroups.map(group => <div key={group.title} className={styles.topicGroup}>
      <p>{group.title}</p>
      <ul>{group.topics.map(topic => <li key={topic.id}>
        <Link href={docsPath(topic.id)} prefetch={false} aria-current={topic.id === active ? 'page' : undefined}>{topic.title}</Link>
      </li>)}</ul>
    </div>)}
  </nav>;
}

function TopicDirectory() {
  return <section className={styles.directory} aria-labelledby="browse-guides">
    <h2 id="browse-guides">Browse the guides</h2>
    <div className={styles.guideGrid}>
      {topicGroups.map(group => <section key={group.title} className={styles.guideGroup}>
        <h3>{group.title}</h3>
        <ul>{group.topics.filter(topic => topic.id !== '').map(topic => <li key={topic.id}>
          <Link href={docsPath(topic.id)} prefetch={false}>{topic.title} <span aria-hidden="true">→</span></Link>
          <p>{topic.description}</p>
        </li>)}</ul>
      </section>)}
    </div>
  </section>;
}

export function DocsPage({ id }: { id: TopicId }) {
  const position = docsTopics.findIndex(topic => topic.id === id);
  const topic = docsTopics[position], previous = docsTopics[position - 1], next = docsTopics[position + 1];
  const group = topicGroups.find(group => group.topics.some(topic => topic.id === id))!;
  const sections = guideContent[id];

  return (
    <div className={styles.layout}>
      <aside className={styles.desktopSidebar}>
        <TopicLinks active={id} />
      </aside>
      <details className={styles.mobileSidebar}>
        <summary>Browse documentation</summary>
        <TopicLinks active={id} />
      </details>

      <main id="guide" tabIndex={-1} className={id ? styles.article : styles.startPage}>
        {id ? <>
          <header className={styles.articleHeader}>
            <p className={styles.breadcrumb}><Link href="/docs">Docs</Link><span aria-hidden="true">/</span>{group.title}</p>
            <h1>{topic.title}</h1>
            <p className={styles.lead}>{topic.description}</p>
          </header>
          <details className={styles.mobileContents}>
            <summary>On this page</summary>
            <PageContents sections={sections} />
          </details>
        </> : <header className={styles.intro}>
          <div>
            <h1>Sketchify documentation</h1>
            <p className={styles.lead}>Draw diagrams, organize a project, and calculate values on the whiteboard. Start with a short walkthrough or choose a feature from the guides.</p>
            <a className={styles.startLink} href="#first-drawing">Make your first drawing <span aria-hidden="true">↓</span></a>
          </div>
          <Image src="/examples/launch-plan.webp" alt="A launch plan with connected shapes, a decision, and a yellow sticky note" width={1200} height={828} unoptimized loading="eager" />
        </header>}
        <div className={styles.prose}>
          {sections.map(section => <section key={section.id} id={section.id} className={styles.section}>
            <h2>{section.title}</h2>
            {section.body}
          </section>)}
        </div>
        {!id && <TopicDirectory />}
        <nav aria-label="Adjacent guides" className={styles.pagination}>
          {previous && <Link href={docsPath(previous.id)}><span>← Previous</span>{previous.title}</Link>}
          {next && <Link href={docsPath(next.id)}><span>Next →</span>{next.title}</Link>}
        </nav>
      </main>
      {id && <aside className={styles.pageContents}>
        <p>On this page</p>
        <PageContents sections={sections} />
      </aside>}
    </div>
  );
}

function PageContents({ sections }: { sections: readonly { id: string; title: string }[] }) {
  return <nav aria-label="On this page">
    <ul>{sections.map(section => <li key={section.id}><a href={'#' + section.id}>{section.title}</a></li>)}</ul>
  </nav>;
}
