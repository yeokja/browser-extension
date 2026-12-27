type Slot = { node: Text; original: string; anchor: Node; inserted: boolean };
type Entry = { parent: Element; slots: Slot[]; translated?: string[] };
type Session = { id: string; entries: Entry[] };
declare global {
  interface Window {
    yeokjaSession?: Session;
  }
}

export type Command =
  | { action: "scan"; id: string }
  | { action: "apply"; id: string; translations: string[][] }
  | { action: "restore" };

// Chrome serializes this function into the tab's isolated world.
// Keep all runtime dependencies inside the function.
export function editPage(command: Command) {
  const exclude = [
    "pre",
    "code",
    "kbd",
    "samp",
    "var",
    "script",
    "style",
    "noscript",
    "template",
    "textarea",
    "input",
    "select",
    "svg",
    "math",
    "canvas",
    "iframe",
    "[hidden]",
    '[aria-hidden="true"]',
    '[translate="no" i]',
    ".notranslate",
    '[contenteditable]:not([contenteditable="false" i])',
    ".monaco-editor",
    ".cm-editor",
    ".CodeMirror",
  ].join(",");
  function eligible(node: Text) {
    const parent = node.parentElement;
    return (
      document.body?.contains(node) &&
      parent &&
      !parent.closest(exclude) &&
      !(parent instanceof HTMLElement && parent.isContentEditable)
    );
  }
  const session = window.yeokjaSession;
  if (command.action === "scan") {
    if (session?.entries.some((entry) => entry.translated !== undefined)) {
      return { status: "already" } as const;
    }
    const entries: Entry[] = [];

    // Even slots contain prose, odd slots are existing inline elements.
    // Missing prose (e.g. after a final </em>) is detached until apply.
    function slot(node: Text, anchor: Node = node): Slot {
      return { node, anchor, original: node.data, inserted: !node.parentNode };
    }
    function scan(parent: Element) {
      let slots: Slot[] = [];
      function flush() {
        if (!slots.length) return;
        if (slots.length % 2 === 0) slots.push(slot(new Text()));
        if (slots.some((s) => /\p{L}/u.test(s.original)))
          entries.push({ parent, slots });
        slots = [];
      }
      for (const child of parent.childNodes) {
        if (child instanceof Text && eligible(child)) {
          if (slots.length % 2 === 1) flush();
          slots.push(slot(child));
        } else if (
          child instanceof HTMLElement &&
          child.matches("em,strong,b,i,a,mark") &&
          child.childNodes.length === 1 &&
          child.firstChild instanceof Text &&
          child.firstChild.data.trim() &&
          eligible(child.firstChild)
        ) {
          if (slots.length % 2 === 0) slots.push(slot(new Text()));
          slots.push(slot(child.firstChild, child));
        } else {
          flush();
          if (child instanceof Element && !child.matches(exclude)) scan(child);
        }
      }
      flush();
    }
    scan(document.body);
    window.yeokjaSession = { id: command.id, entries };
    return {
      status: "ready",
      texts: entries.map((entry) => entry.slots.map((s) => s.original)),
    } as const;
  }
  if (command.action === "restore") {
    let count = 0;
    for (const { slots, translated, parent } of session?.entries ?? []) {
      slots.forEach(({ node, original, inserted }, i) => {
        if (
          node.data === original ||
          node.data !== translated?.[i] ||
          !eligible(node)
        )
          return;
        if (inserted && node.parentNode === parent) node.remove();
        else node.data = original;
        count++;
      });
    }
    delete window.yeokjaSession;
    return { status: "done", count } as const;
  }
  if (
    !session ||
    session.id !== command.id ||
    session.entries.length !== command.translations.length
  )
    return { status: "stale" } as const;
  const changed: Entry[] = [];
  session.entries.forEach((entry, index) => {
    const { parent, slots } = entry;
    const results = command.translations[index];
    if (
      !results ||
      results.length !== slots.length ||
      results.every((v, i) => v === slots[i]?.original)
    )
      return;
    // A changed sibling can invalidate the entire sentence.
    let previous: Node | undefined;
    for (const { node, anchor, original, inserted } of slots) {
      if (inserted) continue;
      if (
        anchor.parentNode !== parent ||
        (previous && previous.nextSibling !== anchor) ||
        (anchor !== node &&
          (node.parentNode !== anchor || anchor.childNodes.length !== 1)) ||
        node.data !== original ||
        !eligible(node)
      )
        return;
      previous = anchor;
    }
    slots.forEach(({ node, inserted }, i) => {
      const value = results[i]!;
      if (node.data === value) return;
      if (inserted && value) {
        const next = slots[i + 1]?.anchor;
        parent.insertBefore(node, next ?? slots[i - 1]!.anchor.nextSibling);
      }
      node.data = value;
    });
    entry.translated = results;
    changed.push(entry);
  });
  session.entries = changed;
  return { status: "done", count: changed.length } as const;
}
