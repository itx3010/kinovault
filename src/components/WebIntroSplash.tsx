import { useCallback, useEffect, useRef, useState } from 'react';
import { isWebsiteRuntime } from '../runtime';

interface WebIntroSplashProps {
  onComplete?: () => void;
}

const WORDMARK = 'KINOVAULT';
const EXIT_START_MS = 1720;
const EXIT_DURATION_MS = 480;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function WebIntroSplash({ onComplete }: WebIntroSplashProps) {
  const [visible, setVisible] = useState<boolean>(() => isWebsiteRuntime() && !prefersReducedMotion());
  const [exiting, setExiting] = useState(false);
  const completedRef = useRef(false);
  const exitTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const finishNow = useCallback((fast = false) => {
    if (completedRef.current) return;
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    setExiting(true);
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
    }
    hideTimerRef.current = window.setTimeout(() => {
      completedRef.current = true;
      setVisible(false);
      onCompleteRef.current?.();
    }, fast ? 220 : EXIT_DURATION_MS);
  }, []);

  useEffect(() => {
    if (!visible) {
      onCompleteRef.current?.();
      return;
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    exitTimerRef.current = window.setTimeout(() => {
      finishNow(false);
    }, EXIT_START_MS);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        finishNow(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    };
  }, [visible, finishNow]);

  if (!visible) return null;

  return (
    <div
      className={`kv-intro${exiting ? ' is-exiting' : ''}`}
      role="dialog"
      aria-label="Welcome to KinoVault"
      aria-live="off"
      onClick={() => finishNow(true)}
    >
      <div className="kv-intro-ambient" aria-hidden="true" />
      <div className="kv-intro-beam" aria-hidden="true" />

      <div className="kv-intro-stage" aria-hidden="true">
        <div className="kv-intro-emblem-wrap">
          <div className="kv-intro-ring" />
          <svg
            className="kv-intro-emblem"
            viewBox="0 0 1024 1024"
            width="108"
            height="108"
            focusable="false"
          >
            <defs>
              <radialGradient id="kv-intro-bg" cx="50%" cy="48%" r="60%">
                <stop offset="0%" stopColor="#1b1b24" />
                <stop offset="100%" stopColor="#0b0b0f" />
              </radialGradient>
              <linearGradient id="kv-intro-red" x1="20%" y1="15%" x2="80%" y2="88%">
                <stop offset="0%" stopColor="#ff2430" />
                <stop offset="45%" stopColor="#e50914" />
                <stop offset="100%" stopColor="#a8060e" />
              </linearGradient>
              <clipPath id="kv-intro-clip">
                <rect x="0" y="0" width="1024" height="1024" rx="225" ry="225" />
              </clipPath>
            </defs>

            <g clipPath="url(#kv-intro-clip)">
              <rect width="1024" height="1024" fill="url(#kv-intro-bg)" />
              <rect
                className="kv-intro-part kv-intro-pillar"
                x="244"
                y="236"
                width="114"
                height="552"
                rx="24"
                fill="url(#kv-intro-red)"
              />
              <path
                className="kv-intro-part kv-intro-chevron"
                d="M 388 476 L 578 248 Q 592 236 610 236 L 686 236 Q 704 236 694 254 L 486 502 Q 478 512 486 522 L 694 770 Q 704 788 686 788 L 610 788 Q 592 788 578 776 L 388 548 Q 374 532 374 512 Q 374 492 388 476 Z"
                fill="url(#kv-intro-red)"
              />
              <path
                className="kv-intro-part kv-intro-play"
                d="M 548 392 Q 548 368 568 380 L 772 496 Q 792 508 792 512 Q 792 516 772 528 L 568 644 Q 548 656 548 632 Z"
                fill="url(#kv-intro-red)"
              />
              <path
                className="kv-intro-part kv-intro-shine"
                d="M 268 240 L 334 240 Q 354 240 354 260 L 354 266 Q 354 246 334 246 L 268 246 Q 248 246 248 266 L 248 260 Q 248 240 268 240 Z"
                fill="#FFFFFF"
                fillOpacity="0.18"
              />
              <path
                className="kv-intro-part kv-intro-shine"
                d="M 552 384 Q 556 376 568 382 L 770 497 L 766 502 L 566 388 Q 556 383 552 390 Z"
                fill="#FFFFFF"
                fillOpacity="0.16"
              />
            </g>
          </svg>
        </div>

        <div className="kv-intro-wordmark" aria-label="KinoVault">
          {WORDMARK.split('').map((letter, idx) => (
            <span
              key={`${letter}-${idx}`}
              className="kv-intro-letter"
              style={{ animationDelay: `${420 + idx * 42}ms` }}
            >
              {letter}
            </span>
          ))}
        </div>

        <div className="kv-intro-bar-track">
          <span className="kv-intro-bar-fill" />
        </div>
      </div>

      <button
        type="button"
        className="kv-intro-skip"
        onClick={(e) => {
          e.stopPropagation();
          finishNow(true);
        }}
      >
        Skip intro
      </button>
    </div>
  );
}
