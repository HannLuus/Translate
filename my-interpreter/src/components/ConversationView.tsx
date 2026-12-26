import { useEffect, useRef } from 'react';
import type { TranslationSegment } from '../types';

interface ConversationViewProps {
  translationText: string;
  isPlayingTts: boolean;
  testingMode?: boolean;
  /** When false, only the English line is shown (no Burmese source text). */
  showBurmese?: boolean;
  segments?: TranslationSegment[];
  panelLabel?: string;
  placeholder?: string;
  englishTranscriptionOnly?: boolean;
  onRemoveSegment?: (segmentId: number) => void;
}

export function ConversationView({
  translationText,
  isPlayingTts,
  testingMode = false,
  showBurmese = true,
  segments,
  panelLabel = 'Translation',
  placeholder = 'Translation will appear here…',
  englishTranscriptionOnly = false,
  onRemoveSegment,
}: ConversationViewProps) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [translationText, segments?.length]);

  const lines = translationText ? translationText.split('\n').filter(Boolean) : [];
  const hasSegments = Boolean(segments && segments.length > 0);

  return (
    <div className="conversation-view">
      <div className="conversation-view__panel conversation-view__panel--translation">
        <p className="conversation-view__label">
          {panelLabel}{isPlayingTts && ' — playing'}
          {testingMode && showBurmese && ' (testing — full script)'}
        </p>
        <div className="conversation-view__content">
          {hasSegments ? (
            <div className="conversation-view__script">
              {segments!.map((s, idx) => {
                const isLatest = idx === segments!.length - 1;
                const burmeseSource =
                  Boolean(s.burmeseText) &&
                  s.speaker !== 'you' &&
                  !englishTranscriptionOnly &&
                  s.burmeseText !== '';
                const showBurmeseArrow = burmeseSource && testingMode && showBurmese;
                return (
                  <div
                    key={s.id}
                    className={`conversation-view__segment${!testingMode && isLatest ? ' conversation-view__live-line--latest' : ''}`}
                  >
                    {onRemoveSegment && (
                      <div className="conversation-view__segment-head">
                        <button
                          type="button"
                          className="conversation-view__remove-btn"
                          onClick={() => onRemoveSegment(s.id)}
                          aria-label="Remove this line"
                          title="Remove this line"
                        >
                          ✕
                        </button>
                      </div>
                    )}
                    {s.speakerName ? (
                      <span className="conversation-view__speaker-name" title={s.speakerPosition || undefined}>
                        {s.speakerName}
                        {s.speakerPosition ? (
                          <span className="conversation-view__speaker-position"> · {s.speakerPosition}</span>
                        ) : null}
                        {': '}
                      </span>
                    ) : null}
                    {showBurmeseArrow ? (
                      <>
                        <span className="conversation-view__burmese">{s.burmeseText}</span>
                        <span className="conversation-view__segment-sep"> → </span>
                        <span className="conversation-view__english">{s.text}</span>
                      </>
                    ) : (
                      <>
                        <span className="conversation-view__english">{s.text}</span>
                        {s.speaker === 'you' && s.burmeseText && (
                          <span className="conversation-view__burmese conversation-view__burmese--sub">
                            {s.burmeseText}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          ) : lines.length > 0 ? (
            <div className="conversation-view__live">
              {lines.map((line, i) => (
                <div
                  key={i}
                  className={`conversation-view__live-line${i === lines.length - 1 ? ' conversation-view__live-line--latest' : ''}`}
                >
                  {line}
                </div>
              ))}
            </div>
          ) : (
            <span className="conversation-view__placeholder">
              {placeholder}
            </span>
          )}
          <div ref={bottomRef} />
        </div>
      </div>
    </div>
  );
}
