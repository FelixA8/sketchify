interface UseCase {
  slug: string;
  heading: [string, string];
  description: string;
  intro: string;
  socialSummary: string;
  action: { href: string; label: string };
  preview: {
    title: string;
    alt: string;
    image?: { path: string; width: number; height: number };
  };
  stepsTitle: string;
  steps: { title: string; detail: string }[];
}

export const useCases: readonly UseCase[] = [
  {
    slug: 'visual-budget-planner',
    heading: ['Visual', 'budget planner'],
    description: 'Plan your monthly budget on a whiteboard. Edit income, bills, spending, and savings in a free Sketchify template that updates what’s left.',
    intro: 'Put income, bills, spending, and savings on one board. Change an amount and see what’s left to budget.',
    socialSummary: 'See what’s left after bills, spending, and savings.',
    action: { href: '/editor?template=monthly-budget', label: 'Use the budget template' },
    preview: {
      title: 'Monthly budget template',
      alt: 'Sample monthly budget with income, fixed bills, flexible spending, savings, and a calculated amount left to budget',
      image: { path: '/templates/monthly-budget.png', width: 1808, height: 1392 },
    },
    stepsTitle: 'Make the monthly budget yours',
    steps: [
      { title: 'Replace the sample amounts', detail: 'Double-click a number to enter your take-home income, bills, spending, or savings target.' },
      { title: 'Try a change', detail: 'Change the groceries or dining-out amount to see how it affects the amount left to budget.' },
      { title: 'Keep a page for each month', detail: 'Duplicate your budget from Pages and layers, then rename the copy for the next month.' },
    ],
  },
  {
    slug: 'visual-habit-board',
    heading: ['Visual', 'habit board'],
    description: 'Make a weekly habit board in Sketchify. Track daily routines with colored marks, add notes, and keep a separate whiteboard page for each week.',
    intro: 'Give each habit a row and each day a spot to check off. At the end of the week, you can see which routines fit and where you missed a day.',
    socialSummary: 'Make a weekly grid and mark each habit as you go.',
    action: { href: '/app', label: 'Make a habit board' },
    preview: {
      title: 'Example weekly habit board',
      alt: 'Example weekly grid tracking walks, reading, and stretching, with purple checks marking completed days',
    },
    stepsTitle: 'Set up a week of habits',
    steps: [
      { title: 'Draw a weekly grid', detail: 'Label seven columns for the days. Give habits like a lunchtime walk or ten minutes of reading their own rows.' },
      { title: 'Mark each day', detail: 'Draw a check when you finish a habit. Add a sticky note if something helped you follow through.' },
      { title: 'Start a fresh week', detail: 'Duplicate the page, clear the old marks on the copy, and use the previous week to decide what to keep.' },
    ],
  },
  {
    slug: 'whiteboard-with-pages-and-layers',
    heading: ['Whiteboard with', 'pages & layers'],
    description: 'Organize diagrams and wireframes in a whiteboard with pages and layers. Duplicate pages, reorder objects, and hide or lock individual layers in Sketchify.',
    intro: 'Keep sketches, wireframes, and alternate designs in separate pages. Open the sidebar to find, reorder, hide, or lock the objects on each page.',
    socialSummary: 'Keep drafts on separate pages and control each layer.',
    action: { href: '/app', label: 'Open the whiteboard' },
    preview: {
      title: 'Pages and layers sidebar',
      alt: 'Sketchify sidebar with Monthly Budget and Daily Calories pages above a list of layers for the selected page',
      image: { path: '/examples/pages-and-tabs.png', width: 440, height: 415 },
    },
    stepsTitle: 'Organize a whiteboard project',
    steps: [
      { title: 'Give each draft a page', detail: 'Open Pages and layers beside the main menu. Add a page for a new diagram or duplicate an existing one to try a variation.' },
      { title: 'Find an object by name', detail: 'Rename layers so you can find specific notes, shapes, and groups. Choose a layer’s icon to bring its object into view.' },
      { title: 'Protect finished work', detail: 'Lock a layer to keep it in place while you edit nearby objects. Hide it when you need a clearer view of the canvas.' },
    ],
  },
];

export function getUseCasePath(slug: string) {
  return `/${slug}`;
}

export function getUseCaseTitle({ heading }: UseCase) {
  return heading.join(' ');
}

export function getUseCaseImageName(slug: string) {
  return `${slug}.png`;
}
