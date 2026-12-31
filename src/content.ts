import type { Translation, Sentence } from "./translate";

export type Slot = {
  node: Text | HTMLElement;
  anchor: ChildNode;
  value: string;
  present: boolean;
};
type Entry = {
  parent: Element;
  slots: Slot[];
  translated?: Slot[];
  sentences?: Sentence[];
};
type Session = {
  id: string;
  entries: Entry[];
  languages?: [string, string];
  study?: { dispose: () => void; index: () => number };
};
declare global {
  interface Window {
    yeokjaSession?: Session;
  }
}

export type Command =
  | { action: "scan"; id: string }
  | {
      action: "apply";
      id: string;
      translations: Translation[];
      sentences: Sentence[][];
      languages: [string, string];
    }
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
  function eligible(node: Text | HTMLElement) {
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
    function slot(node: Text, anchor: ChildNode = node): Slot {
      return { node, anchor, value: node.data, present: !!node.parentNode };
    }
    function isNote(node: HTMLElement) {
      if (
        node.matches(
          'a.footnote, a[role="doc-noteref"], sup[role="doc-noteref"]',
        )
      )
        return true;
      if (
        node.matches("sup") &&
        node.childElementCount === 1 &&
        node.children[0]?.matches('a[href^="#"],a[role="doc-noteref"]') &&
        node.textContent.trim() === node.children[0].textContent.trim()
      )
        return true;
      return (
        node.matches('a[href^="#"]') &&
        /^(?:\[\d+\]|\d+)$/.test(node.textContent.trim()) &&
        (node.textContent.includes("[") ||
          node.matches('a[href^="#fn" i]') ||
          !!node.querySelector("sup"))
      );
    }
    function scan(parent: Element) {
      let slots: Slot[] = [];
      function flush() {
        if (!slots.length) return;
        if (slots.length % 2 === 0) slots.push(slot(new Text()));
        if (slots.some((s) => /\p{L}/u.test(s.value) && s.node instanceof Text))
          entries.push({ parent, slots });
        slots = [];
      }
      for (const child of parent.childNodes) {
        if (child instanceof Text && eligible(child)) {
          if (slots.length % 2 === 1) flush();
          slots.push(slot(child));
        } else if (
          child instanceof HTMLElement &&
          (child.matches("code") || isNote(child)) &&
          eligible(child) &&
          !child.matches('[hidden],[aria-hidden="true"],[contenteditable]') &&
          getComputedStyle(child).display.startsWith("inline")
        ) {
          if (slots.length % 2 === 0) slots.push(slot(new Text()));
          slots.push({
            node: child,
            anchor: child,
            value: child.textContent,
            present: true,
          });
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
      texts: entries.map((entry) =>
        entry.slots.map((s) =>
          s.node instanceof Text
            ? s.value
            : s.node.matches("code")
              ? null
              : { footnote: true as const },
        ),
      ),
    } as const;
  }

  // Apply and undo use the same identity-preserving operation. Validate the
  // entire range before touching it, including any detached original text.
  function render(parent: Element, before: Slot[], after: Slot[]) {
    let previous: ChildNode | undefined;
    for (const { node, anchor, value, present } of before) {
      if (node.textContent !== value) return false;
      if (!present) {
        if (anchor.parentNode) return false;
        continue;
      }
      if (
        anchor.parentNode !== parent ||
        (previous && previous.nextSibling !== anchor) ||
        (node !== anchor &&
          (anchor.firstChild !== node || anchor.childNodes.length !== 1)) ||
        !eligible(node)
      )
        return false;
      previous = anchor;
    }
    if (!previous) return false;
    let next = previous.nextSibling;
    for (const { anchor, present } of after)
      if (!present && anchor.parentNode) anchor.remove();
    for (let i = after.length - 1; i >= 0; i--) {
      const { node, anchor, value, present } = after[i]!;
      if (node instanceof Text && node.data !== value) node.data = value;
      if (!present) continue;
      if (anchor.parentNode !== parent) {
        parent.insertBefore(anchor, next);
      } else if (anchor.nextSibling !== next) {
        parent.moveBefore(anchor, next);
      }
      next = anchor;
    }
    return true;
  }
  if (command.action === "restore") {
    session?.study?.dispose();
    let count = 0;
    for (const { parent, slots, translated } of session?.entries ?? []) {
      if (translated && render(parent, translated, slots)) count++;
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
    const result = command.translations[index];
    if (!result || result.length !== slots.length) return;
    const after: Slot[] = [];
    const used = new Set<number>();
    for (const [position, part] of result.entries()) {
      const source = typeof part === "string" ? position : part.index;
      const slot = slots[source];
      if (!slot || source % 2 !== position % 2 || used.has(source)) return;
      used.add(source);
      const value = typeof part === "string" ? part : part.text;
      if (slot.node instanceof Text) {
        if (value === undefined) return;
        after.push({ ...slot, value, present: position % 2 === 1 || !!value });
      } else {
        if (value !== undefined) return;
        after.push(slot);
      }
    }
    if (
      after.every(
        (s, i) => s.anchor === slots[i]?.anchor && s.value === slots[i]?.value,
      )
    )
      return;
    if (render(parent, slots, after)) {
      entry.translated = after;
      entry.sentences = command.sentences[index];
      changed.push(entry);
    }
  });
  session.languages = command.languages;
  session.entries = changed;
  return { status: "done", count: changed.length } as const;
}
