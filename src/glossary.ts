import type { TranslationProvider } from "./provider";

export const languages: Record<string, string> = {
  en: "영어",
  ko: "한국어",
  ja: "일본어",
  zh: "중국어",
  fr: "프랑스어",
  de: "독일어",
  es: "스페인어",
};
export type Term = {
  source: string;
  target: string;
  preserve: boolean;
  sensitive: boolean;
  from: string;
  to: string;
  domain: string;
};
export type Settings = { enabled: Record<string, boolean>; terms: Term[] };

function pack(
  id: string,
  name: string,
  domain: string,
  enabled: boolean,
  words: Record<string, string>,
) {
  const terms: Term[] = Object.entries(words).map(([source, target]) => ({
    source,
    target: target || source,
    preserve: !target,
    sensitive: !target,
    from: "en",
    to: "ko",
    domain,
  }));
  return { id, name, domain, enabled, terms };
}

export const packs = [
  pack("nix", "Nix 문서", "nix.dev", true, {
    Nix: "",
    NixOS: "",
    Nixpkgs: "",
    "Nix store": "Nix 저장소",
    Portability: "이식성",
    Derivation: "유도식",
  }),
  pack("software", "소프트웨어 개발", "", false, {
    Portability: "이식성",
    Dependency: "의존성",
    Dependencies: "의존성",
    Reproducibility: "재현 가능성",
    "Garbage collection": "가비지 컬렉션",
  }),
  pack("names", "제품명과 언어 이름", "", true, {
    GitHub: "",
    TypeScript: "",
    JavaScript: "",
    "Node.js": "",
    Chromium: "",
  }),
];

export function domainName(value: string) {
  const host = value.trim().toLowerCase();
  if (!host) return "";
  if (
    !/^[\p{L}\p{N}.-]+$/u.test(host) ||
    host
      .split(".")
      .some((label) => !label || label.startsWith("-") || label.endsWith("-"))
  )
    throw Error("도메인만 입력하세요. 예) nix.dev");
  return new URL("https://" + host).hostname;
}
export function validate(value: unknown): Term {
  if (!value || typeof value !== "object")
    throw Error("용어 형식을 확인하세요.");
  const { source, target, preserve, sensitive, from, to, domain } =
    value as Partial<Term>;
  if (
    typeof source !== "string" ||
    !source.trim() ||
    typeof target !== "string" ||
    (!preserve && !target.trim()) ||
    typeof preserve !== "boolean" ||
    typeof sensitive !== "boolean" ||
    typeof domain !== "string" ||
    typeof from !== "string" ||
    typeof to !== "string" ||
    !Object.hasOwn(languages, from) ||
    !Object.hasOwn(languages, to) ||
    from === to
  )
    throw Error("원문, 번역어와 언어 설정을 확인하세요.");
  if (
    [source, target].some(
      (s) => s.length > 200 || /ZXQ|QXZ|YKG|GKY|[\r\n]/i.test(s),
    )
  )
    throw Error(
      "용어는 200자 이내 한 줄로 입력하고 내부 표시 문자열은 제외하세요.",
    );
  return {
    source: source.trim(),
    target: preserve ? source.trim() : target.trim(),
    from,
    to,
    preserve,
    sensitive,
    domain: domainName(domain),
  };
}
export function key(term: Term) {
  return JSON.stringify([
    term.from,
    term.to,
    term.domain,
    term.source.toLowerCase(),
  ]);
}
export async function loadSettings(): Promise<Settings> {
  const { glossary } = await chrome.storage.local.get("glossary");
  const saved = glossary as Settings | undefined;
  return {
    enabled: Object.fromEntries(
      packs.map((p) => [p.id, saved?.enabled[p.id] ?? p.enabled]),
    ),
    terms: saved?.terms.map(validate) ?? [],
  };
}
export function activeTerms(
  settings: Settings,
  host: string,
  from: string,
  to: string,
) {
  const builtin = packs
    .filter((p) => settings.enabled[p.id])
    .flatMap((p) => p.terms);
  // For identical matches personal entries win, then more specific domains.
  return [settings.terms, builtin]
    .flatMap((group) =>
      group
        .filter(
          (t) =>
            t.from === from &&
            t.to === to &&
            (!t.domain || host === t.domain || host.endsWith("." + t.domain)),
        )
        .sort((a, b) => b.domain.length - a.domain.length),
    )
    .sort((a, b) => b.source.length - a.source.length);
}

function particle(word: string, suffix: string) {
  const end = word.charCodeAt(word.length - 1);
  if (end < 0xac00 || end > 0xd7a3) return suffix;
  const final = (end - 0xac00) % 28;
  for (const [a, b] of [
    ["은", "는"],
    ["이", "가"],
    ["을", "를"],
    ["과", "와"],
    ["으로", "로"],
  ] as const) {
    if (suffix === a || suffix === b)
      return final && !(a === "으로" && final === 8) ? a : b;
  }
  return suffix;
}

export class GlossaryTranslationProvider implements TranslationProvider {
  private readonly rules;
  constructor(
    private readonly base: TranslationProvider,
    terms: Term[],
  ) {
    this.rules = terms.map((term) => {
      const literal = term.source
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/\s+/g, "\\s+");
      const boundary =
        term.from === "en" ||
        term.from === "es" ||
        term.from === "de" ||
        term.from === "fr";
      const pattern = boundary
        ? "(?<![\\p{L}\\p{N}_])" + literal + "(?![\\p{L}\\p{N}_])"
        : literal;
      return {
        term,
        regex: new RegExp(pattern, term.sensitive ? "gu" : "giu"),
      };
    });
  }
  async translate(text: string) {
    if (/YKG|GKY/i.test(text)) return this.base.translate(text);
    const matches: {
      start: number;
      end: number;
      value: string;
      ko: boolean;
    }[] = [];
    for (const { regex, term } of this.rules) {
      for (const match of text.matchAll(regex)) {
        const start = match.index,
          end = start + match[0].length;
        if (matches.some((m) => m.start < end && m.end > start)) continue;
        matches.push({
          start,
          end,
          value: term.preserve ? match[0] : term.target,
          ko: term.to === "ko",
        });
      }
    }
    if (!matches.length) return this.base.translate(text);
    matches.sort((a, b) => a.start - b.start);
    if (
      matches.length === 1 &&
      matches[0]!.start === 0 &&
      matches[0]!.end === text.length
    )
      return matches[0]!.value;
    let cursor = 0,
      marked = "";
    for (const [i, m] of matches.entries()) {
      marked += text.slice(cursor, m.start) + `YKG${i}GKY`;
      cursor = m.end;
    }
    const translated = await this.base.translate(marked + text.slice(cursor));
    const seen = new Set<number>();
    const result = translated.replace(
      /YKG\s*(\d+)\s*GKY((?:으로|[은는이가을를과와로])(?=$|[\s\p{P}]))?/giu,
      (token: string, id: string, suffix: string | undefined) => {
        const index = Number(id),
          match = matches[index];
        if (!match || seen.has(index)) return token;
        seen.add(index);
        return (
          match.value +
          (match.ko ? particle(match.value, suffix ?? "") : (suffix ?? ""))
        );
      },
    );
    if (seen.size !== matches.length || /YKG|GKY/i.test(result))
      return this.base.translate(text);
    return result;
  }
  destroy() {
    this.base.destroy();
  }
}
