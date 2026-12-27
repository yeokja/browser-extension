import type { TranslationProvider } from "./provider";
type Translate = (text: string) => Promise<string>;
// Strings are prose. Inline elements refer to their original slot, with no text
// for opaque code whose contents never leave the page.
export type Translation = (string | { index: number; text?: string })[];

function marker(index: number) {
  return `ZXQ${index}QXZ`;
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

async function sentenceParts(
  parts: string[],
  codes: Set<number>,
  first: number,
  translate: Translate,
) {
  const original = {
    parts,
    order: parts.flatMap((_, i) => (i % 2 ? [i] : [])),
  };
  const text = parts.join("");
  const source = text.trim();
  if (!parts.some((value, i) => !codes.has(first + i) && /\p{L}/u.test(value)))
    return original;
  function normalize(text: string) {
    const trimmed = text.trim();
    return codes.size
      ? trimmed.replace(/ZXQ\s*(\d+)\s*QXZ/gi, (_, id: string) => `ZXQ${id}QXZ`)
      : trimmed;
  }
  const result = normalize(await translate(source));
  if (!result) return original;
  const phrases: string[] = [];
  for (const index of original.order) {
    const part = parts[index]!;
    phrases.push(
      codes.has(first + index) ? part : (await translate(part.trim())).trim(),
    );
  }
  let aligned = align(result, phrases);
  // A single formatted phrase may be inflected differently in context.
  const formatted = original.order.filter((index) => !codes.has(first + index));
  if (!aligned && formatted.length === 1 && !/["“”]/.test(source)) {
    const index = formatted[0]!;
    const marked = parts
      .map((part, i) => (i === index ? "“" + part + "”" : part))
      .join("")
      .trim();
    const quoted = normalize(await translate(marked));
    const match = /^([^"“”]*)[“"]([^"“”]+)[”"]([^"“”]*)$/s.exec(quoted);
    if (match && match[2]!.trim()) {
      phrases[(index - 1) / 2] = match[2]!;
      aligned = align(match.slice(1).join(""), phrases);
    }
  }
  if (!aligned) return original;
  // Reject stray markers even when every expected marker was found.
  if (
    codes.size &&
    aligned.parts.some((part, i) => {
      const inline =
        i % 2 === 1 && codes.has(first + aligned.order[(i - 1) / 2]!);
      return !inline && /ZXQ|QXZ/i.test(part);
    })
  )
    return original;
  aligned.parts[0] = text.slice(0, text.indexOf(source)) + aligned.parts[0]!;
  aligned.parts[aligned.parts.length - 1] += text.slice(
    text.indexOf(source) + source.length,
  );
  return aligned;
}

async function translateRun(
  input: (string | null)[],
  language: string,
  translate: Translate,
): Promise<Translation> {
  const codes = new Set<number>();
  const slots = input.map((value, index) => {
    if (value !== null) return value;
    codes.add(index);
    return marker(index);
  });
  const output: Translation = input.map((value, index) =>
    index % 2 ? { index, text: value ?? undefined } : "",
  );
  if (codes.size && /ZXQ|QXZ/i.test(input.join(""))) {
    return input.map((value, index) =>
      index % 2 ? { index, text: value ?? undefined } : value!,
    );
  }
  // Treat line wraps as spaces for segmentation while retaining source offsets.
  const text = slots.join("").replace(/[\r\n]/g, " ");
  const segments =
    slots.length === 1
      ? [{ index: 0, segment: text }]
      : new Intl.Segmenter(language, { granularity: "sentence" }).segment(text);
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
    const translated = await sentenceParts(parts, codes, first, translate);
    translated.parts.forEach((value, i) => {
      if (i % 2 === 0) {
        output[first + i] += value;
      } else {
        const source = first + translated.order[(i - 1) / 2]!;
        output[first + i] = {
          index: source,
          text: codes.has(source) ? undefined : value,
        };
      }
    });
    first = last;
    start = end;
  }
  return output;
}

// This function owns the session. Cache only within a single page translation.
export async function translatePage(
  provider: TranslationProvider,
  runs: (string | null)[][],
  language: string,
  onProgress?: (current: number, total: number) => void,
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
      translations.push(await translateRun(run, language, translate));
    }
    return translations;
  } finally {
    provider.destroy();
  }
}
