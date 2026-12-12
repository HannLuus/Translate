import { useCallback, useEffect, useRef, useState } from 'react';
import { speakText } from './api';

export type SpeechPlayerStatus = 'idle' | 'loading' | 'playing';

/**
 * Max bytes (UTF-8) per TTS request. The server caps at ~4500 bytes; we stay
 * well under that so each chunk synthesizes fast and playback starts quickly.
 * ~2000 bytes of English ≈ 1–2 minutes of audio.
 */
const MAX_CHUNK_BYTES = 2000;

const encoder = new TextEncoder();
const byteLen = (s: string): number => encoder.encode(s).length;

/** Hard-split an over-long string at word boundaries so each part fits maxBytes. */
function splitByBytes(text: string, maxBytes: number): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest) {
    if (byteLen(rest) <= maxBytes) {
      parts.push(rest);
      break;
    }
    // Binary search the longest prefix that fits the byte budget.
    let lo = 0;
    let hi = rest.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (byteLen(rest.slice(0, mid)) <= maxBytes) lo = mid;
      else hi = mid - 1;
    }
    let cut = lo;
    const spaceIdx = rest.lastIndexOf(' ', cut);
    if (spaceIdx > cut * 0.5) cut = spaceIdx;
    const head = rest.slice(0, cut).trim();
    if (head) parts.push(head);
    rest = rest.slice(cut).trim();
  }
  return parts;
}

/** Split a document into TTS-sized chunks, breaking at paragraph/sentence boundaries. */
export function chunkTextForSpeech(text: string, maxBytes = MAX_CHUNK_BYTES): string[] {
  const units: string[] = [];
  for (const para of text.split(/\n+/).map((p) => p.trim()).filter(Boolean)) {
    if (byteLen(para) <= maxBytes) {
      units.push(para);
      continue;
    }
    for (const sentence of para.split(/(?<=[.!?…])\s+/).map((s) => s.trim()).filter(Boolean)) {
      if (byteLen(sentence) <= maxBytes) units.push(sentence);
      else units.push(...splitByBytes(sentence, maxBytes));
    }
  }
  const chunks: string[] = [];
  let current = '';
  for (const unit of units) {
    const candidate = current ? `${current} ${unit}` : unit;
    if (byteLen(candidate) <= maxBytes) {
      current = candidate;
    } else {
      if (current) chunks.push(current);
      current = unit;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

type ChunkFetch = { b64?: string | null; error?: string };

/**
 * Read-aloud player: chunks long text, synthesizes each chunk via /speak,
 * and plays them back-to-back through one Audio element (prefetching the next
 * chunk while the current one plays). A single shared instance means starting
 * one source (minutes / script) automatically stops the other.
 */
export const SPEECH_SPEEDS = [1, 1.25, 1.5, 2] as const;
export type SpeechSpeed = (typeof SPEECH_SPEEDS)[number];

const SPEED_STORAGE_KEY = 'tts_playback_rate';

function loadSavedSpeed(): SpeechSpeed {
  try {
    const raw = Number(localStorage.getItem(SPEED_STORAGE_KEY));
    if (SPEECH_SPEEDS.includes(raw as SpeechSpeed)) return raw as SpeechSpeed;
  } catch {
    /* ignore */
  }
  return 1;
}

export function useSpeechPlayer(onError?: (message: string) => void) {
  const [status, setStatus] = useState<SpeechPlayerStatus>('idle');
  const [activeSource, setActiveSource] = useState<string | null>(null);
  const [playbackRate, setPlaybackRateState] = useState<SpeechSpeed>(loadSavedSpeed);
  const playbackRateRef = useRef<SpeechSpeed>(playbackRate);
  playbackRateRef.current = playbackRate;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const genRef = useRef(0);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const setPlaybackRate = useCallback((rate: SpeechSpeed) => {
    setPlaybackRateState(rate);
    playbackRateRef.current = rate;
    try {
      localStorage.setItem(SPEED_STORAGE_KEY, String(rate));
    } catch {
      /* ignore */
    }
    if (audioRef.current) {
      audioRef.current.playbackRate = rate;
    }
  }, []);

  const stop = useCallback(() => {
    genRef.current += 1;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setStatus('idle');
    setActiveSource(null);
  }, []);

  const play = useCallback(
    async (source: string, text: string, language: 'en-US' | 'my-MM' = 'en-US') => {
      const chunks = chunkTextForSpeech(text);
      if (!chunks.length) return;
      stop();
      const gen = genRef.current;
      setActiveSource(source);
      setStatus('loading');

      // Never rejects, so a prefetched chunk for a cancelled playback can't
      // surface as an unhandled rejection.
      const fetchChunk = async (i: number): Promise<ChunkFetch> => {
        try {
          return { b64: await speakText(chunks[i], language) };
        } catch (e) {
          return { error: e instanceof Error ? e.message : 'Read aloud failed' };
        }
      };

      try {
        let pending: Promise<ChunkFetch> | null = null;
        for (let i = 0; i < chunks.length; i++) {
          if (genRef.current !== gen) return;
          const result = pending ? await pending : await fetchChunk(i);
          if (genRef.current !== gen) return;
          if (result.error) throw new Error(result.error);
          if (!result.b64) continue;
          pending = i + 1 < chunks.length ? fetchChunk(i + 1) : null;
          setStatus('playing');
          await new Promise<void>((resolve) => {
            const audio = new Audio('data:audio/mp3;base64,' + result.b64);
            audio.preservesPitch = true;
            audio.playbackRate = playbackRateRef.current;
            audioRef.current = audio;
            audio.onended = () => resolve();
            audio.onerror = () => resolve();
            void audio.play().catch(() => resolve());
          });
          audioRef.current = null;
        }
        if (genRef.current === gen) {
          setStatus('idle');
          setActiveSource(null);
        }
      } catch (e) {
        if (genRef.current !== gen) return;
        setStatus('idle');
        setActiveSource(null);
        onErrorRef.current?.(e instanceof Error ? e.message : 'Read aloud failed');
      }
    },
    [stop],
  );

  /** Press while this source is active → stop. Press another source → take over. */
  const toggle = useCallback(
    (source: string, text: string, language: 'en-US' | 'my-MM' = 'en-US') => {
      if (status !== 'idle' && activeSource === source) {
        stop();
        return;
      }
      void play(source, text, language);
    },
    [status, activeSource, stop, play],
  );

  useEffect(
    () => () => {
      genRef.current += 1;
      audioRef.current?.pause();
      audioRef.current = null;
    },
    [],
  );

  return { status, activeSource, toggle, stop, playbackRate, setPlaybackRate };
}
