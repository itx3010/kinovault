import { useCallback, useEffect, useRef, useState } from 'react';
import { isWebsiteRuntime } from '../runtime';

interface WebIntroSplashProps {
  onComplete?: () => void;
}

const WORDMARK = '101';
const EXIT_START_MS = 2300;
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
      aria-label="Welcome to 101"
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
                x="186"
                y="262"
                width="104"
                height="500"
                rx="24"
                fill="url(#kv-intro-red)"
              />
              <circle
                className="kv-intro-part kv-intro-chevron"
                cx="512"
                cy="512"
                r="176"
                fill="none"
                stroke="url(#kv-intro-red)"
                strokeWidth="76"
              />
              <path
                className="kv-intro-part kv-intro-play"
                d="M 476 446 Q 476 430 490 438 L 588 498 Q 602 507 602 512 Q 602 517 588 526 L 490 586 Q 476 594 476 578 Z"
                fill="#ffffff"
              />
              <rect
                className="kv-intro-part kv-intro-pillar-right"
                x="734"
                y="262"
                width="104"
                height="500"
                rx="24"
                fill="url(#kv-intro-red)"
              />
              <path
                className="kv-intro-part kv-intro-shine"
                d="M 210 266 L 266 266 Q 286 266 286 286 L 286 292 Q 286 272 266 272 L 210 272 Q 190 272 190 292 L 190 286 Q 190 266 210 266 Z"
                fill="#FFFFFF"
                fillOpacity="0.2"
              />
              <path
                className="kv-intro-part kv-intro-shine"
                d="M 758 266 L 814 266 Q 834 266 834 286 L 834 292 Q 834 272 814 272 L 758 272 Q 738 272 738 292 L 738 286 Q 738 266 758 266 Z"
                fill="#FFFFFF"
                fillOpacity="0.2"
              />
            </g>
          </svg>
        </div>

        <div className="kv-intro-wordmark tabular" aria-label="101">
          {WORDMARK.split('').map((letter, idx) => (
            <span
              key={`${letter}-${idx}`}
              className="kv-intro-letter"
              style={{ animationDelay: `${420 + idx * 75}ms` }}
            >
              {letter}
            </span>
          ))}
        </div>

        <div className="kv-intro-bar-track">
          <span className="kv-intro-bar-fill" />
        </div>

        <div className="kv-intro-powered">
          <span className="kv-intro-powered-label">Powered by</span>
          <span className="kv-intro-powered-brand tabular">962</span>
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
