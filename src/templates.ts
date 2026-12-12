import { createBoundText } from './bound-text';
import { bindNumberBlocks, createFormulaRectangle } from './number-blocks';
import { createElement } from './scene';
import type { Element, Style } from './types';

export interface Template { id: string; name: string; description: string; create(): Element[] }

const INK: Partial<Style> = { fontFamily: 1, roughness: 0 };

// Headings and column backgrounds are locked so dragging a card never moves them.
function label(x: number, y: number, value: string, fontSize = 24): Element {
  const element = createElement('text', x, y, { ...INK, fontSize });
  return { ...element, text: value, width: value.length * fontSize * .5, height: fontSize * 1.25, locked: true };
}

function card(x: number, y: number, width: number, height: number, value: string, fontSize = 20, backgroundColor = '#ffffff'): Element[] {
  const box: Element = {
    ...createElement('rectangle', x, y, { roughness: 0, strokeWidth: 1, backgroundColor, fillStyle: 'solid', roundness: { type: 3, value: 8 } }),
    width, height,
  };
  return [box, createBoundText(box, value, { ...INK, fontSize })];
}

function column(x: number, y: number, width: number, height: number, title: string): Element[] {
  const box: Element = {
    ...createElement('rectangle', x, y, { roughness: 0, strokeWidth: 1, strokeColor: '#c9c7d8', backgroundColor: '#f3f1ff', fillStyle: 'solid', roundness: { type: 3, value: 12 } }),
    width, height, locked: true,
  };
  return [box, label(x + 16, y + 14, title)];
}

function monthlyBudget(): Element[] {
  const columns: [string, [string, string][]][] = [
    ['Income', [['take_home_income', '4000']]],
    ['Fixed bills', [['rent', '1400'], ['utilities', '150'], ['internet', '60']]],
    ['Flexible spending', [['groceries', '400'], ['dining_out', '200'], ['transport', '150']]],
    ['Savings', [['savings', '500']]],
  ];
  const blocks = columns.flatMap(([, rows], x) => rows.map(([name, input], y) =>
    createFormulaRectangle({ x: x * 224, y: 80 + y * 128 }, name, input, 'usd')));
  const left = createFormulaRectangle({ x: 336, y: 488 }, 'left_to_budget',
    '=take_home_income-SUM(rent,utilities,internet)-SUM(groceries,dining_out,transport)-savings', 'usd');
  left.backgroundColor = '#d3f9d8';
  blocks.push(left);
  return [
    label(0, -72, 'Monthly budget', 36),
    label(0, -20, 'Double-click an amount to change it.', 20),
    ...columns.map(([title], x) => label(x * 224, 20, title)),
    ...blocks, ...bindNumberBlocks(blocks),
  ];
}

function dailyCalories(): Element[] {
  const meals = ['breakfast', 'lunch', 'dinner', 'snacks'];
  const blocks = meals.map((name, x) => createFormulaRectangle({ x: x * 224, y: 40 }, name, '0'));
  const total = createFormulaRectangle({ x: 336, y: 200 }, 'daily_total', `=SUM(${meals.join(',')})`);
  total.backgroundColor = '#d3f9d8';
  blocks.push(total);
  return [
    label(0, -72, 'Daily calories', 36),
    label(0, -20, 'Double-click a meal to enter its calories.', 20),
    ...blocks, ...bindNumberBlocks(blocks),
  ];
}

function weeklySprint(): Element[] {
  const columns: [string, string[]][] = [
    ['To do', ['Draft the signup page', 'Write release notes', 'Fix mobile menu']],
    ['In progress', ['Interview two users']],
    ['Done', ['Plan the sprint']],
  ];
  return [
    label(0, -72, 'Weekly sprint', 36),
    ...card(0, 0, 800, 72, 'Sprint goal: ship a signup flow people can finish', 22, '#fff3bf'),
    ...columns.flatMap(([title], x) => column(x * 272, 104, 256, 392, title)),
    ...columns.flatMap(([, tasks], x) => tasks.flatMap((task, y) => card(x * 272 + 16, 168 + y * 104, 224, 80, task))),
  ];
}

function projectRoadmap(): Element[] {
  const columns: [string, string[]][] = [
    ['Now', ['Private beta', 'Onboarding checklist']],
    ['Next', ['Public launch', 'Team accounts']],
    ['Later', ['Mobile app']],
  ];
  return [
    label(0, -72, 'Project roadmap', 36),
    label(0, -20, 'Move milestones between columns. Double-click to add an owner and date.', 20),
    ...columns.flatMap(([title], x) => column(x * 272, 24, 256, 344, title)),
    ...columns.flatMap(([, milestones], x) => milestones.flatMap((milestone, y) =>
      card(x * 272 + 16, 88 + y * 136, 224, 112, `${milestone}\nOwner: ___\nDate: ___`, 18))),
  ];
}

export const TEMPLATES: readonly Template[] = [
  { id: 'monthly-budget', name: 'Visual Monthly Budget', description: 'Plan bills, spending, and savings, and watch what is left to budget.', create: monthlyBudget },
  { id: 'daily-calories', name: 'Daily Calories', description: 'Enter each meal and see the day’s total update as you go.', create: dailyCalories },
  { id: 'weekly-sprint', name: 'Weekly Sprint', description: 'Set a goal and move tasks from To do to Done.', create: weeklySprint },
  { id: 'project-roadmap', name: 'Project Roadmap', description: 'Lay out milestones across Now, Next, and Later with owners and dates.', create: projectRoadmap },
];

export const findTemplate = (id: string | null) => TEMPLATES.find(template => template.id === id);
