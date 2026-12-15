import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Mic, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { detectDevice, isTabAudioMode } from '../lib/deviceDetect';
import type { CaptureMode } from '../types';
import { WavizVisualizer } from './WavizVisualizer';

type MicTestState = 'idle' | 'testing' | 'heard' | 'silent' | 'blocked';

export interface DeviceCheckModalProps {
  mode: CaptureMode;
  onSwitchToMic: () => void;
  onComplete: () => void;
  onClose: () => void;
}

export function DeviceCheckModal({
  mode,
  onSwitchToMic,
  onComplete,
  onClose,
}: DeviceCheckModalProps) {
  const { t } = useI18n();
  const device = detectDevice();
  const tabUnsupported = isTabAudioMode(mode) && !device.supportsTabAudio;

  const [micState, setMicState] = useState<MicTestState>('idle');
  const [micStream, setMicStream] = useState<MediaStream | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(3);
  const cleanupRef = useRef<(() => void) | null>(null);

  const stopTest = useCallback(() => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    setMicStream(null);
  }, []);

  useEffect(() => {
    return () => {
      stopTest();
    };
  }, [stopTest]);

  const runMicTest = useCallback(async () => {
    stopTest();
    setMicState('testing');
    setSecondsLeft(3);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      setMicStream(stream);

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const buffer = new Uint8Array(analyser.fftSize);

      let heardSound = false;
      const startedAt = Date.now();

      const sampleTimer = window.setInterval(() => {
        analyser.getByteTimeDomainData(buffer);
        let sumSq = 0;
        for (let i = 0; i < buffer.length; i += 1) {
          const v = (buffer[i] - 128) / 128;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / buffer.length);
        if (rms > 0.012) {
          heardSound = true;
        }
        const elapsed = Date.now() - startedAt;
        const remaining = Math.max(0, Math.ceil((3000 - elapsed) / 1000));
        setSecondsLeft(remaining);
      }, 100);

      const doneTimer = window.setTimeout(() => {
        window.clearInterval(sampleTimer);
        stream.getTracks().forEach((tr) => tr.stop());
        void ctx.close().catch(() => {});
        setMicStream(null);
        cleanupRef.current = null;
        setMicState(heardSound ? 'heard' : 'silent');
      }, 3000);

      cleanupRef.current = () => {
        window.clearInterval(sampleTimer);
        window.clearTimeout(doneTimer);
        stream.getTracks().forEach((tr) => tr.stop());
        void ctx.close().catch(() => {});
      };
    } catch (err) {
      console.error('[device-check] mic error', err);
      setMicState('blocked');
    }
  }, [stopTest]);

  const micFixKey =
    device.browser === 'safari' || device.isIosSafari
      ? 'deviceCheckMicFixSafari'
      : device.browser === 'firefox'
        ? 'deviceCheckMicFixFirefox'
        : 'deviceCheckMicFixChrome';

  return (
    <div className="guide-overlay" role="dialog" aria-modal="true" aria-labelledby="device-check-title">
      <div className="guide-modal">
        <div className="guide-modal__header">
          <div>
            <h2 id="device-check-title" className="guide-modal__title">
              {t('deviceCheckTitle')}
            </h2>
            <p className="guide-modal__sub">{t('deviceCheckSubtitle')}</p>
          </div>
          <button
            type="button"
            className="guide-modal__close"
            onClick={() => {
              stopTest();
              onClose();
            }}
            aria-label={t('close')}
          >
            <X size={20} />
          </button>
        </div>

        <p className="device-check__meta">
          {t('deviceCheckBrowserLabel')} <strong>{device.label}</strong>
        </p>
        <p className="device-check__headphone-tip" role="note">
          🎧 {t('headphoneRecommendation')}
        </p>

        {tabUnsupported && (
          <div className="device-check__alert" role="alert">
            <AlertTriangle size={20} aria-hidden className="device-check__alert-icon" />
            <div className="device-check__alert-body">
              <strong>{t('deviceCheckTabUnsupportedTitle')}</strong>
              <p>
                {device.isIosSafari
                  ? t('deviceCheckIosSafariBody')
                  : t('deviceCheckFirefoxBody')}
              </p>
              <button
                type="button"
                className="app__btn app__btn--start device-check__switch-btn"
                onClick={() => {
                  stopTest();
                  onSwitchToMic();
                }}
              >
                {t('deviceCheckSwitchMic')}
              </button>
            </div>
          </div>
        )}

        {micState === 'blocked' && (
          <div className="device-check__alert" role="alert">
            <AlertTriangle size={20} aria-hidden className="device-check__alert-icon" />
            <div className="device-check__alert-body">
              <strong>{t('deviceCheckMicBlockedTitle')}</strong>
              <p>{t(micFixKey)}</p>
            </div>
          </div>
        )}

        <div className="device-check__mic-box">
          <WavizVisualizer stream={micStream} active={micState === 'testing'} />

          {micState === 'testing' && (
            <p className="device-check__status">
              {t('deviceCheckTesting')} ({secondsLeft}s)
            </p>
          )}
          {micState === 'heard' && (
            <p className="device-check__status device-check__status--ok">
              <CheckCircle2 size={18} aria-hidden />
              <span>{t('deviceCheckHeardYou')}</span>
            </p>
          )}
          {micState === 'silent' && (
            <p className="device-check__status device-check__status--warn">
              {t('deviceCheckNoSound')}
            </p>
          )}

          <div className="device-check__actions">
            {micState !== 'testing' && (
              <button
                type="button"
                className="app__btn app__btn--secondary"
                onClick={() => void runMicTest()}
              >
                <Mic size={16} aria-hidden />
                <span>
                  {micState === 'idle' ? t('deviceCheckTestMicBtn') : t('deviceCheckTestAgain')}
                </span>
              </button>
            )}

            {micState === 'heard' ? (
              <button
                type="button"
                className="app__btn app__btn--start"
                onClick={() => {
                  stopTest();
                  onComplete();
                }}
              >
                {t('deviceCheckDoneBtn')}
              </button>
            ) : (
              <button
                type="button"
                className="app__btn app__btn--secondary"
                onClick={() => {
                  stopTest();
                  onComplete();
                }}
              >
                {t('deviceCheckSkip')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
