/** Splits minutes/transcript text into headings, bullets and paragraphs, so Word, PDF and the screen all look the same. */
export type RecordBlock =
  | { kind: 'heading'; text: string }
  | { kind: 'bullet' | 'text'; text: string; speaker?: string };

const plain = (s: string) =>
  s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/#{2,}/g, '').replace(/\s+/g, ' ').trim();

/** "Name: what was said" → the name can be shown in bold. Clock times and long phrases are not names. */
function splitSpeaker(line: string): { speaker?: string; text: string } {
  const m = line.match(/^([^:.,;!?]{2,45}):\s+(\S.*)$/u);
  return m && !/\d$/.test(m[1]) ? { speaker: m[1].trim(), text: m[2].trim() } : { text: line };
}

export function parseRecordBlocks(source: string): RecordBlock[] {
  const out: RecordBlock[] = [];
  const paragraphs = source.replace(/\r\n/g, '\n').split(/\n{2,}/);
  for (const paragraph of paragraphs) {
    const lines = paragraph.split('\n').map((l) => l.trim()).filter(Boolean);
    lines.forEach((line, i) => {
      const heading = line.match(/^#{1,6}\s+(.*)$/);
      const bullet = line.match(/^[-*+•]\s+(.*)$/);
      if (heading) {
        const text = plain(heading[1]);
        if (text) out.push({ kind: 'heading', text });
      } else if (bullet) {
        const text = plain(bullet[1]);
        if (text) out.push({ kind: 'bullet', ...splitSpeaker(text) });
      } else {
        const text = plain(line);
        if (!text) return;
        // Older minutes: a short first line without a full stop is the topic title of the paragraph below it.
        if (i === 0 && lines.length > 1 && text.length <= 90 && !/[.!?:။]$/.test(text)) out.push({ kind: 'heading', text });
        else out.push({ kind: 'text', text });
      }
    });
  }
  return out;
}

/** Breaks a long speech into paragraphs of a few sentences. Works word by word, so nothing can get lost. */
export function splitLongText(text: string, target = 420): string[] {
  const out: string[] = [];
  let current = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    current += current ? ` ${word}` : word;
    if (current.length >= target * 0.75 && /[.!?။]["')\]]*$/.test(word)) {
      out.push(current);
      current = '';
    }
  }
  // A very short tail belongs to the paragraph before it.
  if (current && out.length && current.length < 80) out[out.length - 1] += ` ${current}`;
  else if (current) out.push(current);
  return out;
}
