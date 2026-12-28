import {
  languages,
  loadSettings,
  packs,
  key,
  validate,
  type Settings,
  type Term,
} from "./glossary";

function el<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}
const input = (id: string) => el<HTMLInputElement>(id);
const form = document.querySelector("form")!;
const from = el<HTMLSelectElement>("from"),
  to = el<HTMLSelectElement>("to");
for (const [code, name] of Object.entries(languages)) {
  from.add(new Option(name, code, false, code === "en"));
  to.add(new Option(name, code, code === "ko", code === "ko"));
}
let settings: Settings;
let editing: string | undefined;
function message(text: string, error = false) {
  el("notice").textContent = text;
  el("notice").classList.toggle("text-destructive", error);
}
function report(error: unknown) {
  message(
    error instanceof Error ? error.message : "저장하지 못했습니다.",
    true,
  );
}
async function save(next: Settings, notice: string) {
  await chrome.storage.local.set({ glossary: next });
  settings = next;
  render();
  message(notice);
}
// Static Radix markup has no React event loop. Keep ARIA and visual
// state in sync using the attributes emitted by the official components.
function checked(id: string) {
  return el(id).getAttribute("aria-checked") === "true";
}
function setChecked(control: HTMLElement, value: boolean) {
  const state = value ? "checked" : "unchecked";
  control.setAttribute("aria-checked", String(value));
  control.dataset.state = state;
  if (control.getAttribute("role") === "checkbox") {
    const indicator = el<HTMLTemplateElement>(
      "indicator",
    ).content.querySelector('[data-slot="checkbox-indicator"]')!;
    control.replaceChildren(...(value ? [indicator.cloneNode(true)] : []));
  } else {
    control.querySelector<HTMLElement>(
      '[data-slot="switch-thumb"]',
    )!.dataset.state = state;
  }
}
for (const id of ["preserve", "sensitive"]) {
  el(id).onclick = () => {
    setChecked(el(id), !checked(id));
    input("target").disabled = checked("preserve");
  };
}
function reset() {
  form.reset();
  setChecked(el("preserve"), false);
  setChecked(el("sensitive"), false);
  editing = undefined;
  input("target").disabled = false;
  el("save").textContent = "용어 추가";
  el("cancel").hidden = true;
}
function edit(t: Term, personal: boolean) {
  reset();
  editing = personal ? key(t) : undefined;
  from.value = t.from;
  to.value = t.to;
  input("source").value = t.source;
  input("target").value = t.target;
  input("domain").value = t.domain;
  setChecked(el("preserve"), t.preserve);
  setChecked(el("sensitive"), t.sensitive);
  input("target").disabled = t.preserve;
  el("save").textContent = personal ? "변경 저장" : "내 용어로 저장";
  el("cancel").hidden = false;
  message(
    personal
      ? "개인 용어를 수정하고 있습니다."
      : "저장하면 이 조건에서 기본 용어보다 먼저 적용됩니다.",
  );
  form.scrollIntoView({ block: "center" });
  input(t.preserve ? "source" : "target").focus();
}
function button(text: string, click: () => void) {
  const template = el<HTMLTemplateElement>("action");
  const b = template.content
    .querySelector("button")!
    .cloneNode(true) as HTMLButtonElement;
  b.textContent = text;
  b.onclick = click;
  return b;
}
function row(t: Term, personal: boolean) {
  const item = document.createElement("div");
  item.className = "row flex flex-wrap items-center gap-2 py-3 text-sm";
  const text = document.createElement("div"),
    title = document.createElement("b"),
    value = document.createElement("span"),
    scope = document.createElement("small");
  text.className = "flex-1 min-w-32 break-words";
  scope.className = "text-xs text-muted-foreground";
  title.textContent = t.source;
  value.textContent = t.preserve ? "원문 유지" : t.target;
  scope.textContent = [
    languages[t.from] + " → " + languages[t.to],
    t.domain || "전체 사이트",
    t.sensitive ? "대소문자 구분" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  text.append(title, " → ", value, document.createElement("br"), scope);
  item.append(
    text,
    button(personal ? "수정" : "내 용어로 복사", () => edit(t, personal)),
  );
  if (personal)
    item.append(
      button("삭제", () => {
        if (!confirm("‘" + t.source + "’ 항목을 삭제할까요?")) return;
        save(
          {
            ...settings,
            terms: settings.terms.filter((v) => key(v) !== key(t)),
          },
          "용어를 삭제했습니다.",
        )
          .then(() => {
            if (editing === key(t)) reset();
          })
          .catch(report);
      }),
    );
  return item;
}
function list() {
  const query = input("search").value.trim().toLowerCase();
  const rows = settings.terms.filter((t) =>
    [t.source, t.target, t.domain].some((v) => v.toLowerCase().includes(query)),
  );
  el("count").textContent = settings.terms.length + "개";
  el("list").replaceChildren(...rows.map((t) => row(t, true)));
  if (!rows.length) {
    const p = document.createElement("p");
    p.className = "text-sm text-center text-muted-foreground py-4";
    p.textContent = query
      ? "일치하는 용어가 없습니다."
      : "아직 등록한 용어가 없습니다. 위에서 추가하거나 기본 용어를 복사하세요.";
    el("list").append(p);
  }
}
function render() {
  el("packs").replaceChildren(
    ...packs.map((p) => {
      const card = document.createElement("div");
      card.className = "py-4 first:pt-0 last:pb-0";
      const header = document.createElement("div");
      header.className = "pack flex flex-wrap items-center gap-3";
      const info = document.createElement("div"),
        title = document.createElement("b"),
        scope = document.createElement("small");
      info.className = "mr-auto text-sm";
      title.className = "font-medium";
      scope.className = "block text-sm text-muted-foreground";
      title.textContent = p.name;
      scope.textContent =
        (p.domain || "전체 사이트") + " · " + p.terms.length + "개";
      info.append(title, scope);
      const toggle = el<HTMLTemplateElement>("toggle")
        .content.querySelector("button")!
        .cloneNode(true) as HTMLButtonElement;
      toggle.setAttribute("aria-label", p.name);
      setChecked(toggle, !!settings.enabled[p.id]);
      toggle.onclick = () => {
        toggle.disabled = true;
        save(
          {
            ...settings,
            enabled: { ...settings.enabled, [p.id]: !settings.enabled[p.id] },
          },
          p.name + " 설정을 저장했습니다.",
        ).catch((err) => {
          render();
          report(err);
        });
      };
      const details = document.createElement("div");
      details.hidden = true;
      details.append(...p.terms.map((t) => row(t, false)));
      const show = button("용어 보기", () => {
        details.hidden = !details.hidden;
        show.textContent = details.hidden ? "용어 보기" : "접기";
        show.setAttribute("aria-expanded", String(!details.hidden));
      });
      header.append(info, show, toggle);
      card.append(header, details);
      return card;
    }),
  );
  list();
}
el("cancel").onclick = () => {
  reset();
  message("");
};
input("search").oninput = list;
form.onsubmit = async (e) => {
  e.preventDefault();
  try {
    const t = validate({
      source: input("source").value,
      target: input("target").value,
      preserve: checked("preserve"),
      sensitive: checked("sensitive"),
      domain: input("domain").value,
      from: from.value,
      to: to.value,
    });
    const terms = settings.terms.filter((v) => key(v) !== editing);
    if (
      terms.some((v) => key(v) === key(t)) &&
      !confirm("같은 언어와 도메인의 기존 용어를 덮어쓸까요?")
    )
      return;
    await save(
      { ...settings, terms: [t, ...terms.filter((v) => key(v) !== key(t))] },
      "용어를 저장했습니다.",
    );
    reset();
    input("search").value = "";
    list();
  } catch (err) {
    report(err);
  }
};
el("export").onclick = () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(settings, null, 2)], { type: "application/json" }),
  );
  link.download = "yeokja-glossary.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
el("import").onclick = () => input("file").click();
input("file").onchange = async () => {
  const file = input("file").files?.[0];
  input("file").value = "";
  if (!file) return;
  try {
    if (file.size > 2_000_000) throw Error("2MB 이하의 파일을 선택하세요.");
    const data = JSON.parse(await file.text());
    if (
      !Array.isArray(data?.terms) ||
      !packs.every((p) => typeof data.enabled?.[p.id] === "boolean")
    )
      throw Error("역자에서 내보낸 JSON 파일을 선택하세요.");
    const incoming: Term[] = data.terms.map(validate);
    if (
      !confirm(
        incoming.length +
          "개 용어와 기본 설정을 가져올까요? 중복된 개인 용어는 덮어씁니다.",
      )
    )
      return;
    const terms = new Map(settings.terms.map((t) => [key(t), t]));
    incoming.forEach((t) => terms.set(key(t), t));
    await save(
      {
        enabled: Object.fromEntries(
          packs.map((p) => [p.id, data.enabled[p.id]]),
        ),
        terms: [...terms.values()],
      },
      "가져오기를 완료했습니다.",
    );
    reset();
  } catch (err) {
    report(err);
  }
};
async function init() {
  settings = await loadSettings();
  render();
  form.querySelector("fieldset")!.disabled = false;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.glossary) {
      loadSettings()
        .then((latest) => {
          settings = latest;
          render();
        })
        .catch(report);
    }
  });
  const id = location.hash.slice(1);
  if (id) {
    const draft = (await chrome.storage.session.get(id))[id] as
      { source: string; domain: string } | undefined;
    if (draft) {
      await chrome.storage.session.remove(id);
      history.replaceState(null, "", location.pathname);
      input("source").value = draft.source.replace(/\s+/g, " ");
      input("domain").value = draft.domain;
      el("cancel").hidden = false;
      message(
        "선택한 원문과 사이트를 입력했습니다. 번역어를 지정하거나 원문 유지를 선택하세요.",
      );
      input("target").focus();
    }
  }
}
init().catch(report);
