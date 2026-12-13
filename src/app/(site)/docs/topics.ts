interface Topic {
  id: string;
  title: string;
  description: string;
}

export const topicGroups = [
  {
    title: 'Start here',
    topics: [
      { id: '', title: 'Getting started', description: 'Make your first drawing and learn where Sketchify saves your work.' },
      { id: 'templates', title: 'Templates', description: 'Start with a budget, calories tracker, sprint board, or roadmap.' },
    ],
  },
  {
    title: 'Draw and organize',
    topics: [
      { id: 'drawing-tools', title: 'Drawing tools', description: 'Draw, style, select, and arrange objects on the canvas.' },
      { id: 'flowcharts', title: 'Flowcharts and connectors', description: 'Connect shapes with arrows and build a flowchart with keyboard shortcuts.' },
      { id: 'text-and-notes', title: 'Text and sticky notes', description: 'Label shapes, format text and links, and add notes to the canvas.' },
      { id: 'pages-and-layers', title: 'Pages and layers', description: 'Keep drafts on separate pages and find, reorder, hide, or lock layers.' },
      { id: 'frames-and-groups', title: 'Frames and groups', description: 'Organize a larger drawing into sections and move related objects together.' },
    ],
  },
  {
    title: 'Work with data',
    topics: [
      { id: 'tables', title: 'Tables', description: 'Enter and paste data, format cells, and manage rows and columns.' },
      { id: 'formulas', title: 'Writing formulas', description: 'Calculate values in tables, shapes, and labels that update with your inputs.' },
      { id: 'formula-reference', title: 'Formula reference', description: 'Look up syntax and examples for all 40 supported functions.' },
    ],
  },
  {
    title: 'Save and share',
    topics: [
      { id: 'files-and-exports', title: 'Files and exports', description: 'Open drawings and images, save an editable backup, or export PNG and SVG.' },
      { id: 'sharing-and-links', title: 'Sharing and links', description: 'Share a read-only snapshot or link directly to an object in your drawing.' },
    ],
  },
  {
    title: 'Workspace reference',
    topics: [
      { id: 'preferences', title: 'View and preferences', description: 'Navigate the canvas and set the theme, grid, minimap, and control size.' },
      { id: 'shortcuts', title: 'Keyboard shortcuts', description: 'Find keys for drawing, editing, tables, files, and canvas navigation.' },
    ],
  },
] as const satisfies readonly { title: string; topics: readonly Topic[] }[];

export type TopicId = typeof topicGroups[number]['topics'][number]['id'];
export const docsTopics = topicGroups.flatMap<Topic>(group => group.topics);
export const docsPath = (id: string) => id ? '/docs/' + id : '/docs';
