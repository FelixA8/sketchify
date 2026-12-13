import { notFound } from 'next/navigation';
import { DocsPage, docsMetadata } from '../DocsPage';
import { docsTopics, type TopicId } from '../topics';

export const dynamicParams = false;

export function generateStaticParams() {
  return docsTopics.filter(topic => topic.id !== '').map(topic => ({ topic: topic.id }));
}

type TopicPageProps = { params: Promise<{ topic: string }> };

async function readTopic(params: TopicPageProps['params']) {
  const { topic } = await params;
  if (!topic || !docsTopics.some(entry => entry.id === topic)) notFound();
  return topic as TopicId;
}

export async function generateMetadata({ params }: TopicPageProps) {
  return docsMetadata(await readTopic(params));
}

export default async function TopicPage({ params }: TopicPageProps) {
  return <DocsPage id={await readTopic(params)} />;
}
