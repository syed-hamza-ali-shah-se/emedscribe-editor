/** Holds the blocks of a section that is added back, which have their template's ids. */
export const ADDED_BLOCKS = 'addedBlocks';

/** Marks the transaction of `fillFields`: the sources it writes are new, not edited. */
export const FILL = 'fillFields';

/** Marks a transaction that gives every block its right id itself. */
export const IDS_KEPT = 'idsKept';

/** Holds the proposed change to draw over the note, or null to draw none. */
export const PREVIEW = 'previewChanges';

/** True for setContent. TipTap puts this flag on every one of them, as true or false, and on nothing else. */
export const isLoad = transaction => transaction.getMeta('preventUpdate') !== undefined;

/** A load and an Undo or Redo bring a document as it was: its ids and sources are already right. */
export const restoresDocument = transaction => isLoad(transaction) || !!transaction.getMeta('history$');
