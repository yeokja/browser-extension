type Translate = (text: string) => Promise<string>;

// Locate translated phrases only if their positions are unambiguous.
// Never move an element or transfer a link to another phrase.
function align(sentence: string, phrases: string[]) {
  let cursor = 0;
  const parts: string[] = [];
  for (const phrase of phrases) {
    const start = sentence.indexOf(phrase, cursor);
    if (!phrase || start < 0 || start !== sentence.lastIndexOf(phrase)) return;
    parts.push(sentence.slice(cursor, start), phrase);
    cursor = start + phrase.length;
  }
  return [...parts, sentence.slice(cursor)];
}

async function sentenceParts(parts: string[], translate: Translate) {
  const text = parts.join("");
  const source = text.trim();
  if (!/\p{L}/u.test(source)) return parts;
  const result = (await translate(source)).trim();
  if (!result) return parts;
  const phrases: string[] = [];
  for (let i = 1; i < parts.length; i += 2) {
    phrases.push((await translate(parts[i]!.trim())).trim());
  }
  let aligned = align(result, phrases);
  // Inflection can make an isolated phrase differ from its in-context form.
  // Retry a single span with quotation marks, never parse model output as HTML.
  if (!aligned && parts.length === 3 && !/["“”]/.test(source)) {
    const marked = parts
      .map((part, i) => (i === 1 ? "“" + part + "”" : part))
      .join("")
      .trim();
    const match = /^([^"“”]*)[“"]([^"“”]+)[”"]([^"“”]*)$/s.exec(
      (await translate(marked)).trim(),
    );
    if (match && match[2]!.trim()) aligned = match.slice(1);
  }
  if (!aligned) return parts;
  aligned[0] = text.slice(0, text.indexOf(source)) + aligned[0]!;
  aligned[aligned.length - 1] += text.slice(
    text.indexOf(source) + source.length,
  );
  return aligned;
}

export async function translateRun(
  slots: string[],
  language: string,
  translate: Translate,
) {
  if (slots.length === 1) return sentenceParts(slots, translate);
  if (slots.length === 3 && !slots[0]!.trim() && !slots[2]!.trim()) {
    const [translated] = await sentenceParts([slots[1]!], translate);
    return [slots[0]!, translated!, slots[2]!];
  }
  // Hard wraps in documentation are not sentence boundaries. Preserve offsets.
  const text = slots.join("").replace(/[\r\n]/g, " ");
  const segments = new Intl.Segmenter(language, {
    granularity: "sentence",
  }).segment(text);
  const output = slots.map(() => "");
  // Each sentence begins and ends in a prose slot. A boundary inside an
  // inline element is deferred until we can include the element in full.
  let first = 0;
  let start = 0;
  let offset = 0;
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
    const translated = await sentenceParts(parts, translate);
    translated.forEach((value, i) => (output[first + i] += value));
    first = last;
    start = end;
  }
  return output;
}
