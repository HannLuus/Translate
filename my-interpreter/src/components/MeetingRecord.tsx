import { parseRecordBlocks, type RecordBlock } from '../lib/minutesText';

/** The record of the meeting on screen: topic headings with bullet points, names in bold. */
export function MeetingRecord({ text }: { text: string }) {
  const groups: (RecordBlock | RecordBlock[])[] = [];
  for (const block of parseRecordBlocks(text)) {
    const last = groups[groups.length - 1];
    if (block.kind === 'bullet' && Array.isArray(last)) last.push(block);
    else groups.push(block.kind === 'bullet' ? [block] : block);
  }
  const line = (b: RecordBlock) => (
    <>
      {b.kind !== 'heading' && b.speaker ? <strong>{b.speaker}: </strong> : null}
      {b.text}
    </>
  );
  return (
    <div className="app__clean-record">
      {groups.map((g, i) => {
        if (Array.isArray(g)) return <ul key={i} className="app__clean-keypoints">{g.map((b, j) => <li key={j}>{line(b)}</li>)}</ul>;
        return g.kind === 'heading' ? <h4 key={i}>{g.text}</h4> : <p key={i}>{line(g)}</p>;
      })}
    </div>
  );
}
