type Entry = { node: Text; original: string; translated?: string };
type Session = { id: string; entries: Entry[] };
declare global {
  interface Window {
    yeokjaSession?: Session;
  }
}

export type Command =
  | { action: "scan"; id: string }
  | { action: "apply"; id: string; translations: string[] }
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
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node instanceof Text && /\p{L}/u.test(node.data) && eligible(node)) {
        entries.push({ node, original: node.data });
      }
    }
    window.yeokjaSession = { id: command.id, entries };
    return {
      status: "ready",
      texts: entries.map((entry) => entry.original.trim()),
    } as const;
  }
  if (command.action === "restore") {
    let count = 0;
    for (const { node, original, translated } of session?.entries ?? []) {
      if (node.data === translated && eligible(node)) {
        node.data = original;
        count++;
      }
    }
    delete window.yeokjaSession;
    return { status: "done", count } as const;
  }
  if (
    !session ||
    session.id !== command.id ||
    session.entries.length !== command.translations.length
  ) {
    return { status: "stale" } as const;
  }
  const changed: Entry[] = [];
  session.entries.forEach((entry, index) => {
    const { node, original } = entry;
    const result = command.translations[index]?.trim();
    if (
      !result ||
      result === original.trim() ||
      node.data !== original ||
      !eligible(node)
    )
      return;
    // A callback keeps literal replacement patterns such as "$&" intact.
    entry.translated = original.replace(original.trim(), () => result);
    node.data = entry.translated;
    changed.push(entry);
  });
  session.entries = changed;
  return { status: "done", count: changed.length } as const;
}
