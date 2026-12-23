import { useState } from 'react';
import { FileAudio, Monitor, Phone, Sparkles, Users, X } from 'lucide-react';
import { useI18n, type TranslationKey } from '../i18n';
import type { CaptureMode } from '../types';
import { WhyPrepareCard } from './PrepTutorial';

export type GuideChoiceId = 'zoom' | 'phone' | 'room' | 'file';

interface GuideChoiceConfig {
  id: GuideChoiceId;
  mode: CaptureMode;
  titleKey: TranslationKey;
  descKey: TranslationKey;
  steps: [TranslationKey, TranslationKey, TranslationKey];
  imageSrc: string;
  imageAlt: string;
  icon: typeof Monitor;
}

const GUIDE_CHOICES: GuideChoiceConfig[] = [
  {
    id: 'zoom',
    mode: 'desktop',
    titleKey: 'guideChoice1Title',
    descKey: 'guideChoice1Desc',
    steps: ['guideZoomStep1', 'guideZoomStep2', 'guideZoomStep3'],
    imageSrc: '/guide/zoom-tab-audio.png',
    imageAlt: 'Chrome Share tab audio checkbox example',
    icon: Monitor,
  },
  {
    id: 'file',
    mode: 'upload_recording',
    titleKey: 'guideChoice4Title',
    descKey: 'guideChoice4Desc',
    steps: ['guideFileStep1', 'guideFileStep2', 'guideFileStep3'],
    imageSrc: '/guide/file-or-doc.png',
    imageAlt: 'Upload audio file or scanned Burmese document',
    icon: FileAudio,
  },
  {
    id: 'phone',
    mode: 'face_to_face',
    titleKey: 'guideChoice2Title',
    descKey: 'guideChoice2Desc',
    steps: ['guidePhoneStep1', 'guidePhoneStep2', 'guidePhoneStep3'],
    imageSrc: '/guide/phone-speaker.png',
    imageAlt: 'Phone call on speakerphone next to microphone',
    icon: Phone,
  },
  {
    id: 'room',
    mode: 'face_to_face',
    titleKey: 'guideChoice3Title',
    descKey: 'guideChoice3Desc',
    steps: ['guideRoomStep1', 'guideRoomStep2', 'guideRoomStep3'],
    imageSrc: '/guide/in-person-mic.png',
    imageAlt: 'Meeting room microphone setup',
    icon: Users,
  },
];

export interface FirstRunGuideProps {
  onSelectMode: (mode: CaptureMode) => void;
  onStartPrepTutorial?: () => void;
  onClose: () => void;
}

export function FirstRunGuide({ onSelectMode, onStartPrepTutorial, onClose }: FirstRunGuideProps) {
  const { t } = useI18n();
  const [selectedId, setSelectedId] = useState<GuideChoiceId | null>(null);
  const [showProof, setShowProof] = useState(false);

  const selected = GUIDE_CHOICES.find((c) => c.id === selectedId) ?? null;

  const choose = (choice: GuideChoiceConfig) => {
    onSelectMode(choice.mode);
    setSelectedId(choice.id);
  };

  return (
    <div className="guide-overlay" role="dialog" aria-modal="true" aria-labelledby="first-run-guide-title">
      <div className="guide-modal">
        <div className="guide-modal__header">
          <div>
            <h2 id="first-run-guide-title" className="guide-modal__title">
              {selected ? t(selected.titleKey) : t('guideTitle')}
            </h2>
            {!selected && <p className="guide-modal__sub">{t('guideSubtitle')}</p>}
          </div>
          <button
            type="button"
            className="guide-modal__close"
            onClick={onClose}
            aria-label={t('close')}
          >
            <X size={20} />
          </button>
        </div>

        {!selected ? (
          <>
            <div className="guide-prep-step" data-testid="guide-prep-step">
              <div className="guide-prep-step__head">
                <span className="guide-prep-step__badge">
                  <Sparkles size={14} aria-hidden />
                  {t('guidePrepBannerTitle')}
                </span>
                <p className="guide-prep-step__desc">{t('guidePrepBannerDesc')}</p>
                <p className="guide-prep-step__tip">{t('invitePrepTip')}</p>
              </div>
              <div className="guide-prep-step__actions">
                {onStartPrepTutorial && (
                  <button
                    type="button"
                    className="app__btn app__btn--start app__account-btn"
                    onClick={() => {
                      onClose();
                      onStartPrepTutorial();
                    }}
                  >
                    {t('guidePrepOpenTutBtn')}
                  </button>
                )}
                <button
                  type="button"
                  className="app__btn app__btn--secondary app__account-btn"
                  onClick={() => setShowProof((v) => !v)}
                >
                  {showProof ? t('guidePrepHideProofBtn') : t('guidePrepShowProofBtn')}
                </button>
              </div>
              {showProof && <WhyPrepareCard variant="guide" showHeader={false} />}
            </div>

            <div className="guide-choices">
              {GUIDE_CHOICES.map((choice) => {
                const Icon = choice.icon;
                return (
                  <button
                    key={choice.id}
                    type="button"
                    className="guide-choice"
                    onClick={() => choose(choice)}
                  >
                    <span className="guide-choice__icon" aria-hidden>
                      <Icon size={24} />
                    </span>
                    <span className="guide-choice__text">
                      <strong>{t(choice.titleKey)}</strong>
                      <span>{t(choice.descKey)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="guide-modal__footer">
              <button type="button" className="app__btn app__btn--secondary" onClick={onClose}>
                {t('guideSkip')}
              </button>
            </div>
          </>
        ) : (
          <div className="guide-detail">
            <div className="guide-detail__img-wrap">
              <img
                src={selected.imageSrc}
                alt={selected.imageAlt}
                className="guide-detail__img"
                loading="eager"
              />
            </div>

            <ol className="guide-steps">
              <li>
                <span className="guide-steps__badge">{t('guideStep1Label')}</span>
                <span>{t(selected.steps[0])}</span>
              </li>
              <li>
                <span className="guide-steps__badge">{t('guideStep2Label')}</span>
                <span>{t(selected.steps[1])}</span>
              </li>
              <li>
                <span className="guide-steps__badge">{t('guideStep3Label')}</span>
                <span>{t(selected.steps[2])}</span>
              </li>
            </ol>

            {selected.id === 'zoom' && (
              <p className="guide-headphone-tip" role="note">
                🎧 {t('headphoneRecommendation')}
              </p>
            )}
            <p className="guide-headphone-tip" role="note" data-testid="help-internet-drop">
              {t('helpInternetDrop')}
            </p>

            <div className="guide-modal__footer">
              <button
                type="button"
                className="app__btn app__btn--secondary"
                onClick={() => setSelectedId(null)}
              >
                {t('guideBackToChoices')}
              </button>

              {selected.id === 'file' ? (
                <div className="guide-detail__dual-actions">
                  <button
                    type="button"
                    className="app__btn app__btn--start"
                    onClick={() => {
                      onSelectMode('upload_recording');
                      onClose();
                    }}
                  >
                    {t('guideUseAudioFile')}
                  </button>
                  <button
                    type="button"
                    className="app__btn app__btn--start"
                    onClick={() => {
                      onSelectMode('translate_document');
                      onClose();
                    }}
                  >
                    {t('guideUseDocument')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="app__btn app__btn--start"
                  onClick={() => {
                    onSelectMode(selected.mode);
                    onClose();
                  }}
                >
                  {t('guideUseMode')}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
