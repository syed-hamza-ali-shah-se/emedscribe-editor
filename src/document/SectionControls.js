import { Extension } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { Fragment } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { blankSection, missingSections, neighbourOf, placeFor, sectionAt, sectionsOf } from './sections.js';
import { ADDED_BLOCKS } from './transactions.js';
import { BLANK } from './values.js';
import { newBlockId } from '../core/doc.js';

/** The document position before the top-level block at `index`. */
export function positionOf(doc, index) {
  let pos = 0;
  for (let i = 0; i < index; i += 1) pos += doc.child(i).nodeSize;
  return pos;
}

const rangeOf = (doc, { index, end }) => ({ from: positionOf(doc, index), to: positionOf(doc, end) });
const currentSection = ({ doc, selection }) => sectionAt(doc.toJSON(), selection.$from.index(0));

/** What the Section menu shows: the section the cursor is in, where it can go, and what can be added back. */
export function sectionMenu(editor) {
  const { doc, selection } = editor.state;
  const json = doc.toJSON();
  const current = sectionAt(json, selection.$from.index(0));
  const { template } = editor.storage.sectionControls;
  return {
    current,
    canMoveUp: !!current && !!neighbourOf(json, current, -1),
    canMoveDown: !!current && !!neighbourOf(json, current, 1),
    missing: template ? missingSections(json, template) : [],
  };
}

function toolButton(label, text, disabled, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.title = label;
  button.setAttribute('aria-label', label);
  button.disabled = disabled;
  button.tabIndex = -1; // by keyboard: the toolbar's Section menu
  button.addEventListener('click', onClick);
  return button;
}

function headingTools(editor, { canMoveUp, canMoveDown }, isActive) {
  return (_view, getPos) => {
    // The cursor goes along, so Undo works at once and the buttons stay with the section.
    const onHeading = () => editor.chain().focus(getPos() - 1, { scrollIntoView: false });
    const tools = document.createElement('div');
    tools.className = `emeds-section-tools${isActive ? ' is-active' : ''}`;
    tools.contentEditable = 'false';
    tools.addEventListener('mousedown', event => event.preventDefault());
    const buttons = document.createElement('div');
    buttons.append(
      toolButton('Move section up (Alt+Shift+↑)', '↑', !canMoveUp, () => onHeading().moveSection(-1).scrollIntoView().run()),
      toolButton('Move section down (Alt+Shift+↓)', '↓', !canMoveDown, () => onHeading().moveSection(1).scrollIntoView().run()),
      toolButton('Remove section', '✕', false, () => onHeading().removeSection().run()),
    );
    tools.append(buttons);
    return tools;
  };
}

/**
 * Remove, move, add back and start sections. `template` is the document the note was made from. With `requests`, a new
 * section starts with a field for the AI and a line to tell it what to write there.
 */
export const SectionControls = Extension.create({
  name: 'sectionControls',

  addOptions() {
    return { template: null, requests: false };
  },

  addStorage() {
    return { template: this.options.template };
  },

  addCommands() {
    return {
      removeSection: () => ({ tr, dispatch }) => {
        const section = currentSection(tr);
        if (!section) return false;
        if (dispatch) {
          const { from, to } = rangeOf(tr.doc, section);
          closeHistory(tr).delete(from, to);
        }
        return true;
      },

      moveSection: direction => ({ tr, dispatch }) => {
        const section = currentSection(tr);
        const neighbour = section && neighbourOf(tr.doc.toJSON(), section, direction);
        if (!neighbour) return false;
        if (dispatch) {
          // The neighbour is the one that moves, so the cursor and the section's fields stay as they are.
          const { from, to } = rangeOf(tr.doc, neighbour);
          const { content } = tr.doc.slice(from, to);
          const target = rangeOf(tr.doc, section)[direction < 0 ? 'to' : 'from'];
          closeHistory(tr).delete(from, to);
          tr.insert(tr.mapping.slice(tr.steps.length - 1).map(target), content);
        }
        return true;
      },

      addSection: id => ({ tr, state, dispatch }) => {
        const { template } = this.storage;
        const json = tr.doc.toJSON();
        if (!template || !missingSections(json, template).some(section => section.id === id)) return false;
        if (dispatch) {
          const { doc } = tr;
          const start = tr.steps.length;
          const pos = positionOf(doc, placeFor(json, template, id));
          const section = Fragment.fromJSON(state.schema, blankSection(template, id));
          closeHistory(tr).insert(pos, section).setMeta(ADDED_BLOCKS, section);
          tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1)));

          // An empty heading or line that was left of it has the same id.
          const ids = new Set(section.content.map(block => block.attrs.blockId));
          doc.forEach((block, from) => {
            if (!ids.has(block.attrs.blockId)) return;
            const { mapping } = tr;
            tr.delete(mapping.slice(start).map(from), mapping.slice(start).map(from + block.nodeSize, -1));
          });
          tr.scrollIntoView();
        }
        return true;
      },

      /** An empty section after the one the cursor is in, or at the end. */
      newSection: () => ({ tr, state, dispatch }) => {
        if (dispatch) {
          const { heading, paragraph, variable } = state.schema.nodes;
          const index = tr.selection.$from.index(0);
          const after = sectionsOf(tr.doc.toJSON())
            .find(({ level, index: start, end }) => level === 2 && start <= index && index < end);
          const pos = after ? rangeOf(tr.doc, after).to : tr.doc.content.size;
          const field = this.options.requests
            ? variable.create({ key: `own_${newBlockId().replace(/-/g, '').slice(0, 12)}`, kind: 'text', default: BLANK, request: '' })
            : null;
          closeHistory(tr).insert(pos, [heading.create({ level: 2 }), paragraph.create(null, field)]);
          tr.setSelection(TextSelection.create(tr.doc, pos + 1)).scrollIntoView();
        }
        return true;
      },
    };
  },

  // As in Word
  addKeyboardShortcuts() {
    const move = direction => () => this.editor.chain().moveSection(direction).scrollIntoView().run();
    return { 'Alt-Shift-ArrowUp': move(-1), 'Alt-Shift-ArrowDown': move(1) };
  },

  addProseMirrorPlugins() {
    const { editor } = this;
    return [
      new Plugin({
        key: new PluginKey('sectionControls'),
        props: {
          decorations({ doc, selection }) {
            if (!editor.isEditable) return null;
            const json = doc.toJSON();
            const decorations = sectionsOf(json).flatMap(section => {
              const heading = doc.child(section.index);
              const from = positionOf(doc, section.index);
              const to = from + heading.nodeSize;
              const isActive = selection.from > from && selection.to < to;
              const moves = {
                canMoveUp: !!neighbourOf(json, section, -1),
                canMoveDown: !!neighbourOf(json, section, 1),
              };
              const tools = Decoration.widget(to, headingTools(editor, moves, isActive), {
                key: `section-${section.id}-${moves.canMoveUp}-${moves.canMoveDown}-${isActive}`,
                side: -1,
                ignoreSelection: true,
                stopEvent: () => true,
              });
              return heading.content.size
                ? [tools]
                : [tools, Decoration.node(from, to, { class: 'emeds-empty-heading' })];
            });
            return DecorationSet.create(doc, decorations);
          },
        },
      }),
    ];
  },
});
