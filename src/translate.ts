import type { TranslationProvider } from "./provider";
type Translate = (text: string) => Promise<string>;
// Strings are prose. Inline elements refer to their original slot, with no text
// for opaque code and footnotes whose contents never leave the page.
export type Translation = (string | { index: number; text?: string })[];

// Prose offsets are local to the first/last text slots. Inline elements
// between those slots can move, or be opaque, without changing these offsets.
export type Sentence = {
  first: number;
  last: number;
  original: [number, number];
  translated: [number, number];
};

type InputSlot = string | null | { footnote: true };

function spaced(parts: string[], opaque: Set<number>, first: number) {
  return parts
    .map((part, i) => {
      if (!opaque.has(first + i)) return part;
      const before = /[\p{L}\p{N}_]$/u.test(parts[i - 1] ?? "");
      const after = /^[\p{L}\p{N}_]/u.test(parts[i + 1] ?? "");
      return (before ? " " : "") + part + (after ? " " : "");
    })
    .join("")
    .trim();
}

function align(sentence: string, phrases: string[]) {
  const matches = phrases.map((phrase, i) => ({
    phrase,
    index: 2 * i + 1,
    start: sentence.indexOf(phrase),
  }));
  matches.sort((a, b) => a.start - b.start);
  let cursor = 0;
  const parts: string[] = [];
  const order: number[] = [];
  for (const { phrase, index, start } of matches) {
    if (!phrase || start < cursor || start !== sentence.lastIndexOf(phrase))
      return;
    parts.push(sentence.slice(cursor, start), phrase);
    order.push(index);
    cursor = start + phrase.length;
  }
  parts.push(sentence.slice(cursor));
  return { parts, order };
}

function unchanged(parts: string[]) {
  return { parts, order: parts.flatMap((_, i) => (i % 2 ? [i] : [])) };
}

// Split only prose, so neither half can claim the other half's DOM nodes.
function splitClause(parts: string[]) {
  const length = parts.join("").length;
  let offset = 0;
  let best:
    | { i: number; distance: number; start: number; separator: string }
    | undefined;
  for (const [i, part] of parts.entries()) {
    if (i % 2 === 0) {
      for (const match of part.matchAll(/[,;]\s+/g)) {
        const at = offset + match.index;
        const distance = Math.abs(length / 2 - at);
        if (at < 10 || length - at < 10 || (best && best.distance <= distance))
          continue;
        best = { i, distance, start: match.index, separator: match[0] };
      }
    }
    offset += part.length;
  }
  if (!best) return;
  const { i, start, separator } = best;
  return {
    i,
    separator,
    left: [...parts.slice(0, i), parts[i]!.slice(0, start)],
    right: [parts[i]!.slice(start + separator.length), ...parts.slice(i + 1)],
  };
}

async function translateOnce(
  parts: string[],
  opaque: Set<number>,
  first: number,
  translate: Translate,
  checkLength: boolean,
) {
  const original = unchanged(parts);
  const text = parts.join("");
  const source = spaced(parts, opaque, first);
  if (!parts.some((value, i) => !opaque.has(first + i) && /\p{L}/u.test(value)))
    return original;
  function normalize(text: string) {
    const trimmed = text.trim();
    return opaque.size
      ? trimmed.replace(/ZXQ\s*(\d+)\s*QXZ/gi, (_, id: string) => `ZXQ${id}QXZ`)
      : trimmed;
  }
  const result = normalize(await translate(source));

  const phrases: string[] = [];
  for (const index of original.order) {
    const part = parts[index]!;
    phrases.push(
      opaque.has(first + index) ? part : (await translate(part.trim())).trim(),
    );
  }
  let aligned = align(result, phrases);
  // A single formatted phrase may be inflected differently in context.
  const formatted = original.order.filter(
    (index) => !opaque.has(first + index),
  );
  if (!aligned && formatted.length === 1 && !/["“”]/.test(source)) {
    const index = formatted[0]!;
    const marked = spaced(
      parts.map((part, i) => (i === index ? "“" + part + "”" : part)),
      opaque,
      first,
    );
    const quoted = normalize(await translate(marked));
    const match = /^([^"“”]*)[“"]([^"“”]+)[”"]([^"“”]*)$/s.exec(quoted);
    if (match && match[2]!.trim()) {
      phrases[(index - 1) / 2] = match[2]!;
      aligned = align(match.slice(1).join(""), phrases);
    }
  }
  const stray =
    opaque.size &&
    aligned?.parts.some((part, i) => {
      const inline =
        i % 2 === 1 && opaque.has(first + aligned.order[(i - 1) / 2]!);
      return !inline && /ZXQ|QXZ/i.test(part);
    });
  // Chrome can return a fluent first clause with every marker intact.
  // Only apply this length heuristic to long English-to-Korean sentences.
  const short =
    checkLength &&
    source.length >= 180 &&
    aligned &&
    aligned.parts.join("").length < source.length * 0.4;
  if (!result || !aligned || stray || short) return;
  aligned.parts[0] =
    text.slice(0, text.length - text.trimStart().length) + aligned.parts[0]!;
  aligned.parts[aligned.parts.length - 1] += text.slice(text.trimEnd().length);
  return aligned;
}

async function sentenceParts(
  parts: string[],
  opaque: Set<number>,
  first: number,
  translate: Translate,
  checkLength: boolean,
) {
  const full = await translateOnce(
    parts,
    opaque,
    first,
    translate,
    checkLength,
  );
  if (full) return full;
  const split = splitClause(parts);
  if (!split) return unchanged(parts);
  const { left, right, i, separator } = split;
  const a = await translateOnce(left, opaque, first, translate, checkLength);
  if (!a) return unchanged(parts);
  const b = await translateOnce(
    right,
    opaque,
    first + i,
    translate,
    checkLength,
  );
  if (!b) return unchanged(parts);
  const end = a.parts.at(-1)!;
  const joiner = /[.!?。！？]$/.test(end) ? " " : separator;
  return {
    parts: [
      ...a.parts.slice(0, -1),
      end + joiner + b.parts[0]!,
      ...b.parts.slice(1),
    ],
    order: [...a.order, ...b.order.map((index) => index + i)],
  };
}

async function translateRun(
  input: InputSlot[],
  language: string,
  translate: Translate,
  checkLength: boolean,
  sentences: Sentence[],
): Promise<Translation> {
  const opaque = new Set<number>();
  const slots = input.map((value, index) => {
    if (typeof value === "string") return value;
    opaque.add(index);
    const marker = `ZXQ${index}QXZ`;
    return value ? `[${marker}]` : marker;
  });
  const collision =
    opaque.size &&
    input.some((value) => typeof value === "string" && /ZXQ|QXZ/i.test(value));
  const output: Translation = input.map((value, index) =>
    index % 2
      ? { index, text: typeof value === "string" ? value : undefined }
      : collision
        ? slots[index]!
        : "",
  );
  if (collision) return output;
  // Treat line wraps as spaces for segmentation while retaining source offsets.
  const text = slots.join("").replace(/[\r\n]/g, " ");
  const segments = new Intl.Segmenter(language, {
    granularity: "sentence",
  }).segment(text);
  let first = 0,
    start = 0,
    offset = 0;
  const ranges = slots.map((value) => {
    const range = { start: offset, end: offset + value.length };
    offset = range.end;
    return range;
  });
  let last = 0;
  for (const { segment, index } of segments) {
    const end = index + segment.length;
    while (ranges[last]!.end < end) last += 2;
    if (ranges[last]!.start > end) continue;
    const parts = slots.slice(first, last + 1).map((value, i) => {
      const range = ranges[first + i]!;
      return value.slice(Math.max(0, start - range.start), end - range.start);
    });
    const translated = await sentenceParts(
      parts,
      opaque,
      first,
      translate,
      checkLength,
    );
    const before = (output[first] as string).length;
    translated.parts.forEach((value, i) => {
      if (i % 2 === 0) {
        output[first + i] += value;
      } else {
        const source = first + translated.order[(i - 1) / 2]!;
        output[first + i] = {
          index: source,
          text: opaque.has(source) ? undefined : value,
        };
      }
    });
    if (translated.parts.some((part, i) => part !== parts[i])) {
      sentences.push({
        first,
        last,
        original: [start - ranges[first]!.start, end - ranges[last]!.start],
        translated: [before, (output[last] as string).length],
      });
    }
    first = last;
    start = end;
  }
  return output;
}

// This function owns the session. Cache only within a single page translation.
export async function translatePage(
  provider: TranslationProvider,
  runs: InputSlot[][],
  language: string,
  onProgress?: (current: number, total: number) => void,
  targetLanguage?: string,
  sentenceMap?: Sentence[][],
): Promise<Translation[]> {
  const cache = new Map<string, string>();
  async function translate(text: string) {
    const result = cache.get(text) ?? (await provider.translate(text));
    cache.set(text, result);
    return result;
  }

  try {
    const translations: Translation[] = [];
    for (const run of runs) {
      onProgress?.(translations.length + 1, runs.length);
      const sentences: Sentence[] = [];
      translations.push(
        await translateRun(
          run,
          language,
          translate,
          language === "en" && targetLanguage === "ko",
          sentences,
        ),
      );
      sentenceMap?.push(sentences);
    }
    return translations;
  } finally {
    provider.destroy();
  }
}
