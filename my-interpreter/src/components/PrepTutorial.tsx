import { useEffect, useRef, useState } from 'react';
import { Volume2, Play, Pause, Sparkles, X } from 'lucide-react';
import { useI18n, type TranslationKey } from '../i18n';
import {
  CONTEXT_DEMO_AUDIO_SRC,
  CONTEXT_DEMO_RESULTS,
  PREP_TUTORIAL_STEPS,
} from '../lib/exampleProfile';

export interface WhyPrepareCardProps {
  variant?: 'modal' | 'guide' | 'landing';
  showHeader?: boolean;
}

export function WhyPrepareCard({ variant = 'modal', showHeader = true }: WhyPrepareCardProps) {
  const { t } = useI18n();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const el = audioRef.current;
    return () => {
      if (el) {
        el.pause();
      }
    };
  }, []);

  function toggleAudio() {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
    } else {
      void el.play().catch(() => {
        setPlaying(false);
      });
    }
  }

  return (
    <div className={`why-prep why-prep--${variant}`} data-testid="why-prepare-card">
      {showHeader && (
        <div className="why-prep__header">
          <h3 className="why-prep__title">{t('whyPrepTitle')}</h3>
          <p className="why-prep__lead">{t('whyPrepLead')}</p>
        </div>
      )}

      <div className="why-prep__audio-bar">
        <button
          type="button"
          className="why-prep__play-btn"
          onClick={toggleAudio}
          aria-pressed={playing}
        >
          {playing ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}
          <span>{playing ? t('whyPrepPauseBtn') : t('whyPrepPlayBtn')}</span>
        </button>
        <span className="why-prep__audio-icon" aria-hidden>
          <Volume2 size={16} />
        </span>
        <audio
          ref={audioRef}
          src={CONTEXT_DEMO_AUDIO_SRC}
          preload="none"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
        />
      </div>

      <div className="why-prep__grid">
        <div className="why-prep__col why-prep__col--without">
          <span className="why-prep__badge why-prep__badge--without">
            {t('whyPrepWithoutLabel')}
          </span>
          <p className="why-prep__quote">{CONTEXT_DEMO_RESULTS.withoutPrepEn}</p>
        </div>

        <div className="why-prep__col why-prep__col--with">
          <span className="why-prep__badge why-prep__badge--with">
            {t('whyPrepWithLabel')}
          </span>
          <p className="why-prep__quote">{CONTEXT_DEMO_RESULTS.withPrepEn}</p>
        </div>
      </div>

      <p className="why-prep__honest">{t('whyPrepHonestNote')}</p>
    </div>
  );
}

const STEP_COPY_KEYS: { what: TranslationKey; why: TranslationKey }[] = [
  { what: 'prepStep1What', why: 'prepStep1Why' },
  { what: 'prepStep2What', why: 'prepStep2Why' },
  { what: 'prepStep3What', why: 'prepStep3Why' },
  { what: 'prepStep4What', why: 'prepStep4Why' },
  { what: 'prepStep5What', why: 'prepStep5Why' },
  { what: 'prepStep6What', why: 'prepStep6Why' },
  { what: 'prepStep7What', why: 'prepStep7Why' },
];

export interface PrepTutorialProps {
  active: boolean;
  stepIndex: number;
  onStepChange: (nextIndex: number) => void;
  onNowDoYourOwn: () => void;
  onKeepExample: () => void;
  onClearExample: () => void;
  onClose: () => void;
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function PrepTutorial({
  active,
  stepIndex,
  onStepChange,
  onNowDoYourOwn,
  onKeepExample,
  onClearExample,
  onClose,
}: PrepTutorialProps) {
  const { t } = useI18n();
  const [rect, setRect] = useState<SpotlightRect | null>(null);

  const clampedIndex = Math.max(0, Math.min(stepIndex, PREP_TUTORIAL_STEPS.length - 1));
  const step = PREP_TUTORIAL_STEPS[clampedIndex];
  const copy = STEP_COPY_KEYS[clampedIndex];
  const isLast = clampedIndex === PREP_TUTORIAL_STEPS.length - 1;

  useEffect(() => {
    if (!active) {
      setRect(null);
      return;
    }

    let rafId = 0;
    const updateRect = () => {
      const el = document.querySelector(step.targetSelector) as HTMLElement | null;
      if (!el) {
        setRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) {
        setRect(null);
        return;
      }
      setRect({
        top: r.top,
        left: r.left,
        width: r.width,
        height: r.height,
      });
    };

    const el = document.querySelector(step.targetSelector) as HTMLElement | null;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    const timer = window.setTimeout(updateRect, 80);
    updateRect();

    const handleScrollOrResize = () => {
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(updateRect);
    };

    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      window.clearTimeout(timer);
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [active, step.targetSelector, clampedIndex]);

  if (!active) return null;

  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 800;
  const dockTop = rect ? rect.top > viewportH * 0.52 : false;

  return (
    <div
      className="prep-tut-layer"
      role="dialog"
      aria-modal="false"
      aria-label="Meeting preparation tutorial"
      data-testid="prep-tutorial"
      data-step={step.stepNumber}
    >
      <div className="prep-tut-dim" aria-hidden="true" />

      {rect && (
        <div
          className="prep-tut-spotlight"
          aria-hidden="true"
          style={{
            top: Math.max(4, rect.top - 6),
            left: Math.max(4, rect.left - 6),
            width: rect.width + 12,
            height: rect.height + 12,
          }}
        />
      )}

      <div className={`prep-tut-card${dockTop ? ' prep-tut-card--top' : ' prep-tut-card--bottom'}`}>
        <div className="prep-tut-card__head">
          <span className="prep-tut-card__badge">
            <Sparkles size={14} aria-hidden />
            {t('prepTutBadge', { step: step.stepNumber, total: PREP_TUTORIAL_STEPS.length })}
          </span>
          <button
            type="button"
            className="prep-tut-card__close"
            onClick={onClose}
            aria-label={t('prepTutSkip')}
          >
            <X size={18} />
          </button>
        </div>

        <p className="prep-tut-card__what">{t(copy.what)}</p>
        <p className="prep-tut-card__why">{t(copy.why)}</p>
        {step.id === 'people' && (
          <p className="prep-tut-card__tip">{t('invitePrepTip')}</p>
        )}

        <div className="prep-tut-card__actions">
          {clampedIndex > 0 && (
            <button
              type="button"
              className="app__btn app__btn--secondary prep-tut-card__btn"
              onClick={() => onStepChange(clampedIndex - 1)}
            >
              {t('prepTutBack')}
            </button>
          )}

          {!isLast ? (
            <button
              type="button"
              className="app__btn app__btn--start prep-tut-card__btn"
              onClick={() => onStepChange(clampedIndex + 1)}
            >
              {t('prepTutNext')}
            </button>
          ) : (
            <div className="prep-tut-card__finish-group">
              <button
                type="button"
                className="app__btn app__btn--start prep-tut-card__btn"
                onClick={onNowDoYourOwn}
              >
                {t('prepTutNowDoYourOwn')}
              </button>
              <button
                type="button"
                className="app__btn app__btn--secondary prep-tut-card__btn"
                onClick={onKeepExample}
              >
                {t('prepTutKeepExample')}
              </button>
              <button
                type="button"
                className="app__btn app__btn--secondary prep-tut-card__btn"
                onClick={onClearExample}
              >
                {t('prepTutClearExample')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
