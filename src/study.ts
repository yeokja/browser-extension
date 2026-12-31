import type { Slot } from "./content";
import type { Sentence } from "./translate";

export type StudyMode = "inline" | "side" | "off";

// Serialized by chrome.scripting. Keep the document and all ranges in the tab.
export function configureStudy(mode: StudyMode) {
  const session = window.yeokjaSession;
  if (!session?.languages) return;
  const previous = session.study?.index() ?? -1;
  session.study?.dispose();
  delete session.study;
  if (mode === "off") return;
  const [source, target] = session.languages;
  const interactive =
    'a,button,input,select,textarea,summary,[contenteditable],[role="button"],[role="link"]';
  const items = session.entries
    .filter((entry) => !entry.parent.closest(interactive))
    .flatMap((entry) =>
      (entry.sentences ?? []).map((sentence) => ({ entry, sentence })),
    );
  if (!items.length) return;
  type Item = (typeof items)[number];
  const byNode = new WeakMap<Node, { index: number; slot: number }[]>();
  items.forEach(({ entry, sentence: { first, last } }, i) => {
    for (let n = first; n <= last; n++) {
      const { node, present } = entry.translated![n]!;
      if (!present) continue;
      const indices = byNode.get(node) ?? [];
      indices.push({ index: i, slot: n });
      byNode.set(node, indices);
    }
  });
  function read(
    slots: Slot[],
    { first, last }: Sentence,
    [from, to]: [number, number],
  ) {
    return slots
      .slice(first, last + 1)
      .map(({ value }, i) =>
        value.slice(i === 0 ? from : 0, first + i === last ? to : undefined),
      )
      .join("")
      .trim();
  }
  function locate({ entry, sentence }: Item) {
    const slots = entry.translated!;
    const {
      first,
      last,
      translated: [from, to],
    } = sentence;
    const range = document.createRange();
    let started = false;
    let previous: ChildNode | undefined;
    for (let i = first; i <= last; i++) {
      const { node, anchor, present, value } = slots[i]!;
      if (!present) continue;
      if (
        !node.isConnected ||
        anchor.parentNode !== entry.parent ||
        node.textContent !== value ||
        (node !== anchor && !anchor.contains(node)) ||
        (previous && previous.nextSibling !== anchor)
      )
        return;
      previous = anchor;
      const start = i === first ? from : 0,
        end = i === last ? to : value.length;
      if (start === end && node instanceof Text) continue;
      if (!started) {
        if (node instanceof Text) range.setStart(node, start);
        else range.setStartBefore(anchor);
        started = true;
      }
      if (node instanceof Text) range.setEnd(node, end);
      else range.setEndAfter(anchor);
    }
    if (started && !range.collapsed && range.getClientRects().length)
      return range;
  }

  const controller = new AbortController();
  const { signal } = controller;
  const host = document.createElement("span");
  host.setAttribute("data-yeokja-study", mode);
  host.style.cssText =
    mode === "inline"
      ? "all:initial!important;display:block!important;margin:12px 0!important"
      : "all:initial!important;position:fixed!important;z-index:2147483647!important;inset:0 auto auto 0!important;width:0!important;height:0!important";
  const shadow = host.attachShadow({ mode: "open" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
    *{box-sizing:border-box}
    section{position:fixed;overflow:auto;overscroll-behavior:contain;background:white;color:#171717;font:14px/1.5 system-ui,sans-serif;direction:ltr;overflow-wrap:anywhere;color-scheme:light}
    .inline{position:relative;display:block;width:100%;max-height:48vh;border:1px solid #e5e5e5;border-radius:12px;padding:20px;box-shadow:0 4px 16px #0002}
    .side{inset:0 0 0 auto;width:min(400px,35vw);border-left:1px solid #e5e5e5;padding:24px}
    @media(max-width:850px){.side{inset:auto 0 0;width:100%;max-height:48vh;border-top:1px solid #e5e5e5}}
    header,footer,div{display:flex;align-items:center;gap:10px}
    header{font-weight:600;font-size:16px}
    span{font-size:13px;color:#737373;font-weight:400;margin-left:auto}
    div{margin-top:16px;padding-top:16px;border-top:1px solid #e5e5e5;color:#666;justify-content:space-between;font-weight:500}
    p{margin:8px 0 0;font-size:17px;line-height:1.65;white-space:pre-line}
    footer{margin-top:20px;justify-content:space-between}
    button{font:500 14px system-ui;cursor:pointer;background:white;color:#171717;border:1px solid #e5e5e5;border-radius:7px;padding:6px 12px}
    button:hover{background:#f5f5f5}
    button:disabled{opacity:.5;cursor:default}
    header button{border:0;font-size:20px;padding:0 7px}
    div button{font-size:12px;padding:4px 8px}
    footer button:last-child{background:#171717;color:white}
  `);
  shadow.adoptedStyleSheets = [sheet];
  function element<K extends keyof HTMLElementTagNameMap>(
    parent: Node,
    tag: K,
    text = "",
  ) {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.appendChild(el);
    return el;
  }
  const panel = element(shadow, "section");
  panel.lang = "ko";
  panel.className = mode;
  panel.setAttribute("aria-label", "원문 비교");
  const header = element(panel, "header", "원문 비교");
  const count = element(header, "span");
  const dismiss = element(header, "button", "×");
  dismiss.setAttribute("aria-label", "닫기");
  element(panel, "div", source + " 원문");
  const original = element(panel, "p");
  original.setAttribute("aria-live", "polite");
  const label = element(panel, "div", target + " 번역");
  const toggle = element(label, "button", "번역 가리기");
  const translation = element(panel, "p");
  if (mode === "inline") {
    label.remove();
    translation.remove();
  }
  const footer = element(panel, "footer");
  const back = element(footer, "button", "이전");
  const next = element(footer, "button", "다음 문장");
  const highlight = new CSSStyleSheet();
  const key = "yeokja-" + crypto.randomUUID();
  let active = -1,
    masked = false;
  let range: Range | undefined;
  // A text node can contain several translated sentences. Split only while
  // the card is open, then rejoin the exact siblings before restore/navigation.
  let split: { head: Text; tail: Text } | undefined;
  function detach() {
    host.remove();
    if (split) {
      const { head, tail } = split;
      if (head.nextSibling === tail) {
        head.appendData(tail.data);
        tail.remove();
      }
      split = undefined;
    }
  }
  function close() {
    active = -1;
    range = undefined;
    detach();
    CSS.highlights.delete(key);
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
      (s) => s !== highlight,
    );
  }
  function paint() {
    const item = items[active];
    if (!item || !range) return;
    toggle.textContent = masked ? "번역 보기" : "번역 가리기";
    translation.hidden = mode === "inline" || masked;
    translation.textContent = translation.hidden
      ? ""
      : read(item.entry.translated!, item.sentence, item.sentence.translated);
    highlight.replaceSync(`
      ::highlight(${key}){background-color:${masked ? "#aaa;color:transparent" : "#aaa6"}}
      ${mode === "side" ? "@media(min-width:851px){html{margin-right:min(400px,35vw)!important}}" : ""}
    `);
    CSS.highlights.set(key, new Highlight(range));
  }
  function insert(item: Item) {
    const {
      first,
      last,
      translated: [, to],
    } = item.sentence;
    const slots = item.entry.translated!;
    let n = last;
    if (!to) n--;
    while (n > first && !slots[n]!.present) n--;
    const { anchor } = slots[n]!;
    if (n === last && anchor instanceof Text && to < anchor.length) {
      split = { head: anchor, tail: anchor.splitText(to) };
    }
    anchor.after(host);
  }
  function show(index: number) {
    const item = items[index];
    if (!item) return;
    detach();
    const found = locate(item);
    if (!found) return close();
    range = found;
    active = index;
    if (mode === "inline") insert(item);
    else document.body.append(host);
    if (!document.adoptedStyleSheets.includes(highlight))
      document.adoptedStyleSheets.push(highlight);
    original.textContent = read(
      item.entry.slots,
      item.sentence,
      item.sentence.original,
    );
    count.textContent = index + 1 + " / " + items.length;
    back.disabled = index === 0;
    next.disabled = index === items.length - 1;
    panel.scrollTop = 0;
    paint();
    const box = range.getBoundingClientRect();
    const bottom =
      mode === "inline"
        ? innerHeight - panel.offsetHeight - 16
        : panel.offsetTop || innerHeight;
    if (box.top < 0 || box.bottom > bottom)
      window.scrollBy(0, box.top - Math.max(24, (bottom - box.height) / 2));
  }
  function move(step: number) {
    if (!items[active + step]) return;
    detach();
    for (let i = active + step; i >= 0 && i < items.length; i += step) {
      if (locate(items[i]!)) {
        show(i);
        return;
      }
    }
    show(active);
  }
  dismiss.onclick = close;
  back.onclick = () => move(-1);
  next.onclick = () => move(1);
  toggle.onclick = () => {
    masked = !masked;
    paint();
  };
  document.addEventListener(
    "click",
    (e) => {
      if (
        e.defaultPrevented ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.shiftKey ||
        !getSelection()?.isCollapsed ||
        !(e.target instanceof Element) ||
        e.target === host ||
        e.target.closest(interactive)
      )
        return;
      const point = document.caretPositionFromPoint(e.clientX, e.clientY);
      if (!point) return;
      let node = point.offsetNode,
        offset = point.offset;
      if (!(node instanceof Text)) return;
      const hit = document.createRange();
      hit.selectNodeContents(node);
      if (
        !Array.from(hit.getClientRects()).some(
          (b) =>
            b.left <= e.clientX &&
            b.right >= e.clientX &&
            b.top <= e.clientY &&
            b.bottom >= e.clientY,
        )
      )
        return;
      if (split && node === split.tail) {
        offset += split.head.length;
        node = split.head;
      }
      const indices = byNode.get(node);
      if (!indices) return;
      for (const { index: i, slot } of indices) {
        const {
          first,
          last,
          translated: [start, end],
        } = items[i]!.sentence;
        if (
          (slot === first && offset < start) ||
          (slot === last && offset > end)
        )
          continue;
        if (
          slot === last &&
          offset === end &&
          offset < node.textContent!.length
        )
          continue;
        if (i === active) close();
        else show(i);
        break;
      }
    },
    { signal },
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (
        active < 0 ||
        e.defaultPrevented ||
        e.altKey ||
        e.shiftKey ||
        e.ctrlKey ||
        e.metaKey ||
        (e.target instanceof Element && e.target.closest(interactive))
      )
        return;
      if (e.key === "Escape") close();
      else if (e.key === "ArrowLeft") move(-1);
      else if (e.key === "ArrowRight") move(1);
      else return;
      e.preventDefault();
    },
    { signal },
  );

  session.study = {
    index: () => active,
    dispose() {
      controller.abort();
      close();
    },
  };
  if (previous >= 0) show(previous);
}
