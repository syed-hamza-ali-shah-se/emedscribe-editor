// §2.7 of the architecture doc: follow-up carry-forward.
//
// TEMPLATE-CENTRIC three-way merge. The follow-up TEMPLATE drives block order;
// prior-note state decides what each template block becomes:
//
//   for each block T of followupTemplate (in template order):
//     T.blockId in priorDoc      -> carry the user's block verbatim, then
//                                    refresh any variables whose key is in
//                                    regeneratedKeys with newValues
//     T.blockId in priorSnapshot -> the user DELETED it; skip (stays deleted)
//     otherwise                  -> template gained the block; instantiate
//                                    it fresh with newValues
//
//   Prior-doc blocks whose id is in NEITHER the snapshot NOR the follow-up
//   template are USER ADDITIONS: they are re-inserted immediately after the
//   nearest preceding prior-doc block that survives the merge (at the very
//   top when none precedes them).
//
//   Prior-doc blocks whose id is in the snapshot but NOT in the follow-up
//   template are template-driven content the follow-up doesn't want (e.g. the
//   INITIAL-only title line) — they are dropped, which is what makes
//   differing INITIAL/FOLLOW_UP titles come out right instead of duplicated.
//
// Fallbacks (both return plain instantiation, i.e. today's behavior):
//   - missing priorDoc or priorSnapshot (legacy note, pasted prior note)
//   - the follow-up template shares no blockIds with either prior input
//     (unrelated templates)

import { clone, walk, blocksOf, blockIdOf } from './doc.js';
import { formatVariableDisplay } from './values.js';
import { instantiate } from './instantiate.js';

const START = '__start__';

function refreshRegenerated(block, newValues, regeneratedKeys) {
  walk(block, node => {
    if (node.type !== 'variable') return;
    const attrs = node.attrs || {};
    if (!regeneratedKeys.has(attrs.key)) return;
    const display = formatVariableDisplay(newValues[attrs.key], attrs.default);
    node.content = display ? [{ type: 'text', text: display }] : [];
  });
}

export function mergeFollowup(priorDoc, priorSnapshot, followupTemplate, newValues = {}, regeneratedKeys = []) {
  const fallback = () => instantiate(followupTemplate, newValues);
  if (!priorDoc || !priorSnapshot || !followupTemplate) return fallback();

  const templateBlocks = blocksOf(followupTemplate);
  const priorBlocks = blocksOf(priorDoc);
  const snapshotIds = new Set(blocksOf(priorSnapshot).map(blockIdOf).filter(Boolean));
  const templateIds = new Set(templateBlocks.map(blockIdOf).filter(Boolean));

  const priorById = new Map();
  for (const block of priorBlocks) {
    const id = blockIdOf(block);
    if (id && !priorById.has(id)) priorById.set(id, block);
  }

  const sharesAnything =
    [...templateIds].some(id => priorById.has(id) || snapshotIds.has(id));
  if (!sharesAnything) return fallback();

  // User additions, grouped by the nearest preceding surviving prior block.
  const additionsByAnchor = new Map();
  let anchor = START;
  for (const block of priorBlocks) {
    const id = blockIdOf(block);
    if (id && templateIds.has(id)) {
      anchor = id; // this block survives the merge
      continue;
    }
    if (id && snapshotIds.has(id)) continue; // template-driven, dropped by follow-up
    if (!additionsByAnchor.has(anchor)) additionsByAnchor.set(anchor, []);
    additionsByAnchor.get(anchor).push(block);
  }

  const regenerated = new Set(regeneratedKeys || []);
  const result = [];
  const emitAdditions = key => {
    for (const block of additionsByAnchor.get(key) || []) result.push(clone(block));
  };

  emitAdditions(START);
  for (const templateBlock of templateBlocks) {
    const id = blockIdOf(templateBlock);
    if (id && priorById.has(id)) {
      const carried = clone(priorById.get(id));
      refreshRegenerated(carried, newValues, regenerated);
      result.push(carried);
      emitAdditions(id);
    } else if (id && snapshotIds.has(id)) {
      // user deletion — stays deleted
    } else {
      result.push(...blocksOf(instantiate({ type: 'doc', content: [templateBlock] }, newValues)));
    }
  }

  return { type: 'doc', content: result };
}
