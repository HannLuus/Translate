import { useEffect, useRef } from 'react';
import type { TranslationSegment } from '../types';

interface ConversationViewProps {
  translationText: string;
  isPlayingTts: boolean;
  testingMode?: boolean;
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
  const hasSpeakerTags = Boolean(segments?.some((s) => s.speaker === 'you'));

  return (
    <div className="conversation-view">
      <div className="conversation-view__panel conversation-view__panel--translation">
        <p className="conversation-view__label">
          {panelLabel}{isPlayingTts && ' — playing'}
          {testingMode && ' (testing — full script)'}
        </p>
        <div className="conversation-view__content">
          {hasSegments && (testingMode || hasSpeakerTags) ? (
            <div className="conversation-view__script">
              {segments!.map((s, idx) => {
                const isYou = s.speaker === 'you';
                const isLatest = idx === segments!.length - 1;
                return (
                  <div
                    key={s.id}
                    className={`conversation-view__segment${isYou ? ' conversation-view__segment--you' : ''}${!testingMode && isLatest ? ' conversation-view__live-line--latest' : ''}`}
                  >
                    {isYou && (
                      <div className="conversation-view__segment-head">
                        <span className="conversation-view__speaker-tag">You</span>
                        {onRemoveSegment && (
                          <button
                            type="button"
                            className="conversation-view__remove-btn"
                            onClick={() => onRemoveSegment(s.id)}
                            aria-label="Remove this line"
                            title="Remove this line"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    )}
                    {isYou ? (
                      <>
                        <span className="conversation-view__english">{s.text}</span>
                        {s.burmeseText && (
                          <span className="conversation-view__burmese conversation-view__burmese--sub">
                            {s.burmeseText}
                          </span>
                        )}
                      </>
                    ) : !testingMode || englishTranscriptionOnly || s.burmeseText == null || s.burmeseText === '' ? (
                      <span className="conversation-view__english">{s.text}</span>
                    ) : (
                      <>
                        <span className="conversation-view__burmese">{s.burmeseText}</span>
                        <span className="conversation-view__segment-sep"> → </span>
                        <span className="conversation-view__english">{s.text}</span>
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
