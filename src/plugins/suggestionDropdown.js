// Shared vanilla-DOM dropdown for the Suggestion-based plugins (dot phrases,
// template variable insert). Appended to <body>, styled by styles.css, driven
// entirely by Suggestion's render lifecycle — no Vue/Teleport so the package
// stays renderer-agnostic.
//
// Interaction rules (each one exists because its absence broke click-to-select
// in the consuming apps):
// - mousedown ANYWHERE in the dropdown (item, padding, header) is
//   preventDefault-ed at the root, so a press can never blur the editor and
//   end the suggestion session before the selection lands;
// - items select on mousedown, with click as a fallback (after a successful
//   mousedown selection the plugin exits and the dropdown is removed, so the
//   click fallback sees a detached root and no-ops);
// - hovering only moves the highlight class — it never rebuilds the list and
//   never scrolls, so the element under the pointer can't shift between the
//   press and the release; keyboard navigation is what scrolls.

function createRoot(title, hint) {
  const root = document.createElement('div');
  root.className = 'emeds-dot-dropdown';
  root.innerHTML = `
    <div class="emeds-dot-header">
      <span class="emeds-dot-title"></span>
      <span class="emeds-dot-hint"></span>
    </div>
    <ul class="emeds-dot-list"></ul>
  `;
  root.querySelector('.emeds-dot-title').textContent = title;
  root.querySelector('.emeds-dot-hint').textContent = hint;
  return root;
}

/**
 * Returns a Suggestion `render()` value. `renderItem(li, item)` fills in one
 * list element (spans, text) — listeners and classes are handled here.
 */
export function createSuggestionDropdown({
  title,
  hint = '↑↓ navigate · Enter select · Esc close',
  renderItem,
  extraClass = '',
}) {
  let root = null;
  let listEl = null;
  let items = [];
  let lis = [];
  let selectedIndex = 0;
  let commandFn = null;

  const select = item => commandFn?.(item);

  const setActive = (index, scrollTo) => {
    selectedIndex = index;
    lis.forEach((li, i) => li.classList.toggle('is-active', i === selectedIndex));
    if (scrollTo) lis[selectedIndex]?.scrollIntoView?.({ block: 'nearest' });
  };

  const buildList = () => {
    if (!listEl) return;
    listEl.innerHTML = '';
    lis = items.map((item, index) => {
      const li = document.createElement('li');
      li.className = 'emeds-dot-item';
      renderItem(li, item);
      li.addEventListener('mousedown', e => {
        e.preventDefault();
        select(item);
      });
      li.addEventListener('click', () => {
        if (root?.isConnected) select(item);
      });
      li.addEventListener('mouseenter', () => setActive(index, false));
      listEl.appendChild(li);
      return li;
    });
    setActive(Math.min(selectedIndex, Math.max(items.length - 1, 0)), false);
  };

  const position = clientRect => {
    const rect = clientRect?.();
    if (!rect || !root) return;
    root.style.position = 'fixed';
    root.style.zIndex = '2147483000';
    root.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 300))}px`;
    root.style.top = `${rect.bottom + 4}px`;
  };

  const update = props => {
    items = props.items || [];
    commandFn = props.command;
    if (root) root.style.display = items.length ? '' : 'none';
    buildList();
    position(props.clientRect);
  };

  return {
    onStart: props => {
      root = createRoot(title, hint);
      if (extraClass) root.classList.add(extraClass);
      root.addEventListener('mousedown', e => e.preventDefault());
      listEl = root.querySelector('.emeds-dot-list');
      selectedIndex = 0;
      document.body.appendChild(root);
      update(props);
    },
    onUpdate: update,
    onKeyDown: ({ event }) => {
      if (!items.length) return false;
      if (event.key === 'ArrowDown') {
        setActive((selectedIndex + 1) % items.length, true);
        return true;
      }
      if (event.key === 'ArrowUp') {
        setActive((selectedIndex - 1 + items.length) % items.length, true);
        return true;
      }
      if (event.key === 'Enter') {
        select(items[selectedIndex]);
        return true;
      }
      if (event.key === 'Escape') {
        if (root) root.style.display = 'none';
        return true;
      }
      return false;
    },
    onExit: () => {
      root?.remove();
      root = null;
      listEl = null;
      items = [];
      lis = [];
      commandFn = null;
    },
  };
}
