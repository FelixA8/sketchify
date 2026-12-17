import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { tools } from '../../../whiteboard/tools';
import { formulaGroups } from './formula-reference';
import type { TopicId } from './topics';
import styles from './docs.module.css';

interface GuideSection {
  id: string;
  title: string;
  body: ReactNode;
}

function GuideTable({ headers, rows, caption }: {
  headers: readonly string[];
  rows: readonly (readonly ReactNode[])[];
  caption?: string;
}) {
  return <table>
    {caption && <caption>{caption}</caption>}
    <thead><tr>{headers.map(header => <th key={header} scope="col">{header}</th>)}</tr></thead>
    <tbody>{rows.map(([label, ...cells], index) => <tr key={index}>
      <th scope="row">{label}</th>
      {cells.map((cell, index) => <td key={index}>{cell}</td>)}
    </tr>)}</tbody>
  </table>;
}

function ExampleAmounts() {
  return <GuideTable caption="Example table" headers={['Row', 'A', 'B']} rows={[
    ['1', 'Status', 'Amount'],
    ['2', 'Open', '20'],
    ['3', 'Closed', '5'],
    ['4', 'Open', '10'],
  ]} />;
}

export const guideContent: Record<TopicId, readonly GuideSection[]> = {
  '': [
    { id: 'first-drawing', title: 'Make your first drawing', body: <>
      <ol>
        <li><Link href="/app" prefetch={false}>Open the dashboard</Link> and select <strong>Create project</strong>. Choose <strong>Rectangle</strong> or press <kbd>R</kbd>, then drag on the canvas.</li>
        <li>With the rectangle selected, press <kbd>Enter</kbd> and type <strong>Draft</strong>. Choose <strong>Done</strong> to finish.</li>
        <li>Draw a second rectangle called <strong>Review</strong>. Use <strong>Arrow</strong> (<kbd>A</kbd>) to connect them. Drag either rectangle to see its arrow move with it.</li>
        <li>Click the project name beside the main menu to rename your drawing. Press <kbd>Enter</kbd> to save the name.</li>
      </ol>
      <p>Choose <strong>Main menu › Project dashboard</strong> to switch projects. Use Quick search to find a project by name or pin one to keep it at the top. Drag a project to a collection or choose <strong>Move to…</strong> from its menu. Deleting a collection keeps the projects in All projects. To recover a removed project, open Trash and select Restore.</p>
      <p>For a larger example, <a href="/examples/launch-plan.sketchify" download>download the launch plan</a> and open it from <strong>Main menu › Open a drawing</strong>.</p>
    </> },
    { id: 'save-your-work', title: 'Save your work', body: <p className={styles.callout}>
      Sketchify autosaves in this browser profile. Choose <strong>Main menu › Save to file</strong> to download all pages in an editable <code>.sketchify</code> backup. See <Link href="/docs/files-and-exports">Files and exports</Link> for page exports and opening drawings.
    </p> },
  ],
  templates: [
    { id: 'choose-a-template', title: 'Choose a template', body: <>
      <p>Open <strong>Main menu › Templates</strong> or go to the <Link href="/templates">template gallery</Link>. Open a template, then double-click the sample text or amounts to replace them.</p>
      <GuideTable headers={['Template', 'Try this']} rows={[
        [<Link href="/editor?template=monthly-budget" prefetch={false} key="budget">Visual Monthly Budget</Link>, 'Change rent or groceries and watch the amount left to budget update.'],
        [<Link href="/editor?template=daily-calories" prefetch={false} key="calories">Daily Calories</Link>, 'Enter the calories for each meal to calculate a daily total.'],
        [<Link href="/editor?template=weekly-sprint" prefetch={false} key="sprint">Weekly Sprint</Link>, 'Change the sprint goal and drag a task from To do to In progress.'],
        [<Link href="/editor?template=project-roadmap" prefetch={false} key="roadmap">Project Roadmap</Link>, 'Give a milestone an owner and date, then move it between Now, Next, and Later.'],
      ]} />
    </> },
    { id: 'make-a-copy', title: 'Keep a version for the next cycle', body: <p>
      Open <strong>Pages and layers</strong>, duplicate the template page, and rename the copy. For a budget, name the pages <strong>January</strong> and <strong>February</strong> so you can change February’s amounts and keep January as a record.
    </p> },
  ],
  'drawing-tools': [
    { id: 'draw-on-the-canvas', title: 'Draw on the canvas', body: <>
      <ul>
        <li><strong>Rectangle</strong> (<kbd>R</kbd>), <strong>Diamond</strong> (<kbd>D</kbd>), and <strong>Ellipse</strong> (<kbd>O</kbd>) make the basic shapes. Hold <kbd>Shift</kbd> while drawing a rectangle or ellipse for a square or circle.</li>
        <li><strong>Arrow</strong> (<kbd>A</kbd>) and <strong>Line</strong> (<kbd>L</kbd>) can attach to other objects. Hold <kbd>Shift</kbd> to snap the angle.</li>
        <li><strong>Draw</strong> (<kbd>P</kbd>) makes a freehand stroke. <strong>Eraser</strong> (<kbd>E</kbd>) removes objects you drag across.</li>
        <li>Press <kbd>Q</kbd> or click <strong>Keep drawing tool active</strong> to draw several objects with the same tool.</li>
      </ul>
    </> },
    { id: 'select-and-arrange', title: 'Select and arrange objects', body: <>
      <p>Use <strong>Selection</strong> (<kbd>V</kbd>) to click an object. <kbd>Shift</kbd>-click or drag a box around several objects to select them together. Drag to move, pull a handle to resize, or use the arrow keys to nudge.</p>
      <p>Drag the circular rotation handle above a selection, or below a selected table. Hold <kbd>Shift</kbd> to snap the angle in 15° steps. The right-click menu includes stacking, flipping, duplication, locking, and copy and paste.</p>
    </> },
    { id: 'style-an-object', title: 'Style an object', body: <>
      <p>Open <strong>Properties</strong> for the selection. Shapes support stroke color, width, line pattern, opacity, and sloppiness. A background color lets you choose hachure, cross hatch, or solid fill. Rectangles offer sharp or rounded corners with an adjustable radius.</p>
      <p className={styles.callout}><strong>Example.</strong> Draw a wide rectangle as a wireframe window. Use a solid pale background, duplicate it with <kbd>Ctrl/⌘</kbd> + <kbd>D</kbd>, and try a dashed stroke on the copy to mark an alternate layout.</p>
    </> },
  ],
  flowcharts: [
    { id: 'attach-a-connector', title: 'Attach an arrow or line', body: <>
      <ol>
        <li>Choose <strong>Arrow</strong> or <strong>Line</strong>. Start near the edge, center, or side midpoint of a rectangle, ellipse, diamond, or standalone text.</li>
        <li>Drag toward the next object. A small marker indicates a center or midpoint you can attach to.</li>
        <li>To reconnect an existing arrow, select it and drag either endpoint onto a new object. Drag the endpoint away to detach it.</li>
      </ol>
      <p>Attachments follow their objects as they move, resize, or rotate. Use <strong>Preferences › Arrow binding</strong> to enable automatic attachment while drawing.</p>
    </> },
    { id: 'route-an-arrow', title: 'Route an arrow around a shape', body: <p>
      Select an arrow and choose <strong>Straight</strong>, <strong>Curved</strong>, or <strong>Right angle</strong> in Properties. Drag a bend handle to change the route. Right-angle segments can route a branch around another step.
    </p> },
    { id: 'build-with-the-keyboard', title: 'Build a flowchart with the keyboard', body: <>
      <p>Select a rectangle, ellipse, or diamond, then press <kbd>Ctrl/⌘</kbd> and an arrow key. Sketchify adds a matching blank shape connected by an elbow arrow. Hold the modifier and press the same arrow again to preview more nodes. Release the modifier to commit the row or column, or press <kbd>Escape</kbd> to cancel.</p>
      <p className={styles.callout}><strong>Example.</strong> Label a diamond <strong>Approved?</strong>, add a node to the right for <strong>Publish</strong>, then return to the diamond and add a node below for <strong>Revise</strong>.</p>
    </> },
  ],
  'text-and-notes': [
    { id: 'add-text', title: 'Add standalone text or a shape label', body: <>
      <p>Choose <strong>Text</strong> (<kbd>T</kbd>) and click to place standalone text. For a label that moves with its rectangle, ellipse, or diamond, select the shape and press <kbd>Enter</kbd>. You can also double-click its border.</p>
      <p>Double-click the text to edit it. Use <strong>Done</strong> or <kbd>Ctrl/⌘</kbd> + <kbd>Enter</kbd> to finish. For standalone text, drag the side handles to wrap the text at its existing font size, or choose <strong>Fit text</strong> in Properties to restore automatic width.</p>
    </> },
    { id: 'format-text-and-links', title: 'Format a phrase or add a link', body: <>
      <p>While editing, select a phrase and choose <strong>Bold</strong>, <strong>Italic</strong>, <strong>Underline</strong>, or <strong>Link</strong> in the formatting toolbar. <kbd>Ctrl/⌘</kbd> + <kbd>K</kbd> opens the link field. When editing is finished, <kbd>Ctrl/⌘</kbd>-click the linked text to follow it.</p>
      <p>Use Properties to change the font, size, color, or alignment of a label or text box. To turn a shape label into separate text, select the shape and choose <strong>Unbind text</strong> from its right-click menu.</p>
    </> },
    { id: 'add-a-sticky-note', title: 'Add a sticky note', body: <>
      <p>Choose <strong>Sticky note</strong> (<kbd>N</kbd>). Click for a square note or drag to size it, then type. Double-click the paper to edit it later. Properties controls paper color, text styling, and alignment.</p>
      <p className={styles.callout}><strong>Example.</strong> Put a yellow note with an open question beside your diagram. Bold the question and link the words <strong>Research notes</strong> to the relevant document.</p>
    </> },
  ],
  'pages-and-layers': [
    { id: 'manage-pages', title: 'Add, duplicate, or reorder pages', body: <>
      <p>Click <strong>Pages and layers</strong> beside the main menu. Use the add-page button for a blank canvas. Open the <strong>…</strong> menu on a page to rename, duplicate, reorder, or delete it.</p>
      <p>Each page has its own canvas, background, view, and undo history for the current session. <strong>Save to file</strong> includes every page.</p>
    </> },
    { id: 'manage-layers', title: 'Find, move, hide, or lock a layer', body: <>
      <p>Layers list the frontmost objects first. Click a layer name to rename it, or use the eye and lock buttons to control visibility and editing. These controls apply to descendants as well.</p>
      <p>Drag a layer near the top or bottom of another row to change stacking order. Drop it in the middle of a frame or group to move it inside. The layer menu also offers <strong>Move up</strong>, <strong>Move down</strong>, and <strong>Move to</strong>.</p>
      <figure>
        <Image src="/examples/pages-and-tabs.webp" width={440} height={415} alt="Sketchify’s Pages and layers sidebar with two project pages and their layer list" unoptimized />
        <figcaption>The upper list switches pages. The lower list contains objects on the current page.</figcaption>
      </figure>
    </> },
    { id: 'keep-a-draft', title: 'Keep an alternate draft', body: <p className={styles.callout}>
      Duplicate your wireframe page and name it <strong>Mobile draft</strong>. On the copy, lock the screen outline and hide finished annotations while you move the controls around.
    </p> },
  ],
  'frames-and-groups': [
    { id: 'create-a-frame', title: 'Frame a section of the canvas', body: <>
      <p>Choose <strong>Frame</strong> (<kbd>F</kbd>) and drag a boundary around a section. For an existing selection, right-click and choose <strong>Wrap selection in frame</strong>. Click the frame name to rename it.</p>
      <p>Use the layer tree to expand the frame and select specific objects. Moving or rotating the frame moves or rotates its contents together.</p>
    </> },
    { id: 'group-objects', title: 'Group objects and edit individual members', body: <>
      <p>Select two or more objects and press <kbd>Ctrl/⌘</kbd> + <kbd>G</kbd> or choose <strong>Group</strong> in the right-click menu. The group can be moved, resized, rotated, duplicated, and copied as a unit.</p>
      <p>Double-click or press <kbd>Enter</kbd> to enter a selected group and work on its members. Press <kbd>Escape</kbd> to exit. Use <kbd>Ctrl/⌘</kbd> + <kbd>Shift</kbd> + <kbd>G</kbd> to ungroup the selected level.</p>
      <p className={styles.callout}><strong>Example.</strong> Put a screen layout in a frame called <strong>Checkout</strong>. Group the icon and the text in a button so you can duplicate the button as one object.</p>
    </> },
  ],
  tables: [
    { id: 'create-a-table', title: 'Create a table and enter data', body: <>
      <p>Choose <strong>Table</strong> (<kbd>B</kbd>). Click the canvas for a 3 × 3 table or drag to set the table’s overall size. Click a cell and type, or double-click to edit an existing cell. Press <kbd>Enter</kbd> to commit and move down or <kbd>Tab</kbd> to commit and move across. <kbd>Shift</kbd> + <kbd>Enter</kbd> adds a line break while editing.</p>
      <p>Copy cells from a spreadsheet and paste them into the top-left destination cell. Sketchify can add rows or columns to make room. A table can have up to 1,024 rows and 1,024 columns. A single paste can contain up to 10,000 non-empty cells and 10,000 characters per cell.</p>
    </> },
    { id: 'adjust-the-grid', title: 'Adjust the grid and format cells', body: <>
      <p>Drag an inside grid line to resize neighboring rows or columns. Use the plus buttons beside the grid or the row and column menus to insert tracks. Those menus also move, delete, equalize, and fit tracks to their content.</p>
      <p>Drag across cells on a selected table, or extend a cell selection with <kbd>Shift</kbd> and the arrow keys. Use the table’s context menu to merge, unmerge, copy, or clear cells. In Properties, set line color, cell or table fill, text styling, and alignment.</p>
    </> },
    { id: 'calculate-a-total', title: 'Calculate a total in the table', body: <p className={styles.callout}>
      Enter <code>12</code> in <code>A1</code>, <code>8</code> in <code>A2</code>, and <code>=SUM(A1:A2)</code> in <code>A3</code>. The result is <strong>20</strong>. Change <code>A2</code> to <code>13</code> to see it update to <strong>25</strong>. See <Link href="/docs/formulas">Writing formulas</Link> for ranges and canvas references.
    </p> },
  ],
  formulas: [
    { id: 'enter-a-formula', title: 'Enter a formula', body: <>
      <ol>
        <li>Double-click a table cell, shape label, or text box. Start with <code>=</code>, then type an expression such as <code>=12*3</code>.</li>
        <li>Commit with <kbd>Enter</kbd> in a table or <strong>Done</strong> on the canvas. The result is <strong>36</strong>.</li>
        <li>Double-click the result to reopen the expression. If you want the result inside a sentence, write <code>Total [=12*3] units</code>, which displays <strong>Total 36 units</strong>.</li>
      </ol>
      <p>Use <code>+</code>, <code>-</code>, <code>*</code>, and <code>/</code> for arithmetic, parentheses for grouping, and percentage literals such as <code>10%</code>. Numeric comparisons <code>=</code>, <code>&lt;&gt;</code>, <code>&lt;</code>, <code>&lt;=</code>, <code>&gt;</code>, and <code>&gt;=</code> return <code>1</code> for true and <code>0</code> for false.</p>
    </> },
    { id: 'use-references', title: 'Reference cells and canvas values', body: <>
      <p>Use <code>A1</code> for a cell, <code>A1:A3</code> for a range, or <code>A:A</code> for a whole column in the current table. Outside that table, prefix the address with its name, such as <code>=SUM(budget.B2:B4)</code>. Addresses use the first row and column as <code>A1</code>.</p>
      <p>Names in formulas match the names in Layers. Click a layer name to edit it, or right-click the component name on the canvas and choose <strong>Set component name</strong>. For a canvas input, enter <code>25</code> in a rectangle’s label and name its layer <code>price</code>. A separate text box containing <code>=price*4</code> displays <strong>100</strong>. While editing a formula, you can also click an input object or drag over a range of cells to insert the reference.</p>
      <p className={styles.callout}>Keep whole-column totals outside the column they read. A formula that includes its own cell produces a circular reference.</p>
    </> },
    { id: 'reference-other-pages', title: 'Reference another page', body: <>
      <p>Write the page name, <code>!</code>, then the address: <code>=Sales!B2</code> or <code>=SUM(Sales!A1:A3)</code>. Put names with spaces or punctuation in single quotes, such as <code>=&apos;Q1 Sales&apos;!B2</code>, and write an apostrophe inside a name twice.</p>
      <p>If the other page has several tables, include the table name: <code>=Sales!table_2.B2</code>. Named values work the same way, as in <code>=Sales!price</code>. While typing a formula, choose a page from the suggestions to see its tables and named values.</p>
      <p>Results stay current when the other page changes, and renaming a page updates the formulas that use it. Deleting a referenced page leaves those formulas with a missing reference. Page names must be different from each other, ignoring capitals.</p>
      <p>Cells can be clicked to insert a reference only on the current page. Cutting a table and pasting it on another page does not move the references to it.</p>
    </> },
    { id: 'filter-and-format-results', title: 'Filter values and format results', body: <>
      <ExampleAmounts />
      <p>Enter <code>=SUMIF(A2:A4,&quot;Open&quot;,B2)</code> elsewhere in the table. The <strong>Open</strong> rows add up to <strong>30</strong>. The first cell of the result range, <code>B2</code>, aligns with the start of the criteria range, <code>A2</code>.</p>
      <p>Quoted criteria can include comparisons such as <code>&quot;&gt;=10&quot;</code> or case-insensitive wildcard patterns such as <code>&quot;Open*&quot;</code>. Use <code>?</code> for one character and <code>~</code> to escape a wildcard. When editing a formula, use <strong>Format result</strong> to set decimals, percentages, or currency. Format changes the display while other formulas continue to use the numeric value.</p>
      <p>If a formula reports an error, check the reference names and the cells it reads. <code>=IFERROR(A1/B1,0)</code> supplies a zero when the division cannot be evaluated. See the <Link href="/docs/formula-reference">Formula reference</Link> for syntax and examples.</p>
    </> },
  ],
  'formula-reference': [
    { id: 'function-syntax', title: 'Function syntax', body: <>
      <p>Start with <code>=</code>, then write the function name and its comma-separated arguments in parentheses. Function names are case-insensitive. Brackets in the syntax below mark optional arguments. For example, <code>=LOG(100)</code> uses the default base of 10.</p>
      <p>Use cell or named value references where a function accepts a number. Arguments marked <code>values…</code> accept a list of numbers, references, or cell ranges. For examples that use <code>A1</code> addresses, enter the formula in a cell outside the range it reads.</p>
    </> },
    ...formulaGroups.map(group => ({
      id: group.id,
      title: group.title,
      body: <>
        {group.id === 'conditional-totals' && <ExampleAmounts />}
        <GuideTable headers={['Function', 'Example and result']} rows={group.formulas.map(([signature, description, example, result]) => [
          <span key="signature"><code>{signature}</code><small>{description}</small></span>,
          <span key="example"><code>{example}</code><small>{result}</small></span>,
        ])} />
      </>,
    })),
  ],
  'files-and-exports': [
    { id: 'open-a-file', title: 'Open a drawing or add an image', body: <>
      <p>Choose <strong>Main menu › Open a drawing</strong> or press <kbd>Ctrl/⌘</kbd> + <kbd>O</kbd> to open a <code>.sketchify</code> project or a supported <code>.excalidraw</code> scene. You can also drag the file onto the whiteboard.</p>
      <p>To add an image to the current drawing, drag the image file onto the canvas or paste it from your clipboard. Supported formats include PNG, JPEG, WebP, GIF, AVIF, and BMP.</p>
    </> },
    { id: 'save-an-editable-file', title: 'Save an editable copy', body: <p>
      Choose <strong>Save to file</strong> or press <kbd>Ctrl/⌘</kbd> + <kbd>S</kbd> for a <code>.sketchify</code> file containing every project page. To save a single page or selection, use <strong>Export image › Save editable page (.excalidraw)</strong> and choose the scope under <strong>Include</strong>.
    </p> },
    { id: 'export-an-image', title: 'Export PNG, SVG, or a clipboard image', body: <>
      <ol>
        <li>To export part of a page, select its objects first. In <strong>Main menu › Export image</strong>, choose <strong>Entire page</strong> or <strong>Selected elements</strong>.</li>
        <li>Use the preview to check the background, dark mode, and 1×, 2×, or 3× scale. Turn off <strong>Background</strong> for transparency.</li>
        <li>Choose <strong>PNG</strong>, <strong>SVG</strong>, or <strong>Copy to clipboard</strong>. The clipboard button copies a PNG. The object context menu also offers copying a selection as SVG.</li>
      </ol>
      <p>Image exports include visible layers. PNG output is capped at 8,192 pixels on its longest side. SVG retains vector geometry.</p>
      <p className={styles.callout}><strong>Example.</strong> Save the whole project as a backup, then export just the approved flowchart as a transparent SVG for a slide.</p>
    </> },
  ],
  'sharing-and-links': [
    { id: 'share-a-snapshot', title: 'Share a read-only snapshot', body: <>
      <ol>
        <li>Open <strong>Main menu › Share read-only link</strong> and create the link.</li>
        <li>Copy the complete link. Anyone with the link can open and copy the snapshot of your visible pages.</li>
      </ol>
      <p>The browser encrypts the snapshot before upload and puts the key in the link. The snapshot includes displayed formula results. Hidden layers, formula source expressions, object links, and lock state stay out of the shared copy.</p>
      <p className={styles.callout}><strong>Example.</strong> Send a review link after the first draft. Later edits stay in your project. Create another link when you want to share the revised version.</p>
    </> },
    { id: 'link-to-an-object', title: 'Copy a link to an object', body: <>
      <p>Select one object, right-click, and choose <strong>Copy link to object</strong>. Open the link in the browser profile that has the saved drawing. Sketchify switches to the object’s page and brings it into view.</p>
      <p>To attach a destination to an object, select it and choose <strong>Add link</strong> or <strong>Edit link</strong> from its context menu. A link on certain words inside a label uses the <Link href="/docs/text-and-notes#format-text-and-links">text formatting toolbar</Link>.</p>
    </> },
  ],
  preferences: [
    { id: 'navigate-the-canvas', title: 'Pan, zoom, and fit the drawing', body: <>
      <p>Use the <strong>Hand</strong> tool (<kbd>H</kbd>) or hold <kbd>Space</kbd> while dragging to pan. Use the zoom controls or <kbd>Ctrl/⌘</kbd> + <kbd>+</kbd> / <kbd>−</kbd>. Press <kbd>Shift</kbd> + <kbd>1</kbd> to fit the drawing or <kbd>Shift</kbd> + <kbd>0</kbd> to zoom to 100%.</p>
      <p>Enable <strong>Minimap</strong> in Preferences to navigate large drawings. Click or drag within it to change the view. The <strong>Canvas &amp; shape properties</strong> preference shows measurements and the drawing’s storage size.</p>
    </> },
    { id: 'change-the-workspace', title: 'Change the workspace appearance', body: <>
      <p>Use <strong>Appearance</strong> and <strong>Canvas background</strong> in the main menu to change the theme and page color. Under <strong>Preferences</strong>, set <strong>Icon and text size</strong> to Small, Medium, or Large. This changes the controls at your current drawing zoom.</p>
      <p>Enable <strong>Grid</strong> to show grid lines and snap objects into place. <strong>Arrow binding</strong> controls auto-attachment, and <strong>Toolbar hints</strong> shows shortcuts and tips for the active tool. Preferences are saved in this browser.</p>
    </> },
    { id: 'use-zen-mode', title: 'Focus on the drawing', body: <p className={styles.callout}>
      For a presentation, fit the drawing with <kbd>Shift</kbd> + <kbd>1</kbd> and turn on <strong>Zen mode</strong> from Preferences or with <kbd>Alt/Option</kbd> + <kbd>Z</kbd>. Press <kbd>Escape</kbd> to restore the toolbar and panels.
    </p> },
  ],
  shortcuts: [
    { id: 'tool-keys', title: 'Tool keys', body: <>
      <p>Press <kbd>?</kbd> on the whiteboard to open its shortcut list. Use <kbd>⌘</kbd> on macOS and <kbd>Ctrl</kbd> on Windows or Linux. <kbd>Option</kbd> is <kbd>Alt</kbd> on Windows or Linux.</p>
      <GuideTable headers={['Tool', 'Letter', 'Number']} rows={tools.map(([, label, number, shortcut]) => [
        label, <kbd key="letter">{shortcut.toUpperCase()}</kbd>, number && <kbd key="number">{number}</kbd>,
      ])} />
    </> },
    { id: 'edit-and-navigate', title: 'Edit and navigate', body: <GuideTable headers={['Action', 'Keys']} rows={[
      ['Pan the canvas', <span key="pan"><kbd>Space</kbd> + drag</span>],
      ['Fit drawing / Reset zoom', <span key="zoom"><kbd>Shift</kbd> + <kbd>1</kbd> / <kbd>Shift</kbd> + <kbd>0</kbd></span>],
      ['Undo / Redo', <span key="history"><kbd>Ctrl/⌘</kbd> + <kbd>Z</kbd> / <kbd>Ctrl/⌘</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd></span>],
      ['Copy / Cut / Paste', <span key="clipboard"><kbd>Ctrl/⌘</kbd> + <kbd>C</kbd> / <kbd>X</kbd> / <kbd>V</kbd></span>],
      ['Duplicate', <span key="duplicate"><kbd>Ctrl/⌘</kbd> + <kbd>D</kbd> or <kbd>Alt/Option</kbd> + drag</span>],
      ['Open / Save a drawing', <span key="files"><kbd>Ctrl/⌘</kbd> + <kbd>O</kbd> / <kbd>S</kbd></span>],
      ['Group / Ungroup', <span key="group"><kbd>Ctrl/⌘</kbd> + <kbd>G</kbd> / <kbd>Ctrl/⌘</kbd> + <kbd>Shift</kbd> + <kbd>G</kbd></span>],
      ['Nudge / Delete selection', <span key="selection">Arrow keys / <kbd>Delete</kbd> or <kbd>Backspace</kbd></span>],
      ['Keep drawing tool active', <kbd key="keep">Q</kbd>],
      ['Toggle grid / Toggle zen mode', <span key="view"><kbd>Ctrl/⌘</kbd> + <kbd>&apos;</kbd> / <kbd>Alt/Option</kbd> + <kbd>Z</kbd></span>],
    ]} /> },
    { id: 'text-and-table-keys', title: 'Text and table keys', body: <>
      <GuideTable headers={['Action', 'Keys']} rows={[
        ['Bold / Italic / Underline', <span key="format"><kbd>Ctrl/⌘</kbd> + <kbd>B</kbd> / <kbd>I</kbd> / <kbd>U</kbd></span>],
        ['Add or edit a link', <span key="link"><kbd>Ctrl/⌘</kbd> + <kbd>K</kbd></span>],
        ['Finish / Cancel text editing', <span key="finish"><kbd>Ctrl/⌘</kbd> + <kbd>Enter</kbd> / <kbd>Escape</kbd></span>],
        ['Edit selected cell', <span key="edit"><kbd>Enter</kbd> or <kbd>F2</kbd></span>],
        ['Next / Previous table cell', <span key="cell"><kbd>Tab</kbd> / <kbd>Shift</kbd> + <kbd>Tab</kbd></span>],
        ['New line inside a cell', <span key="line"><kbd>Shift</kbd> + <kbd>Enter</kbd></span>],
      ]} />
      <p className={styles.callout}><strong>Example.</strong> Press <kbd>B</kbd> and click to add a table. After typing in the first cell, press <kbd>Tab</kbd> to enter a value in the cell to its right.</p>
    </> },
  ],
};
