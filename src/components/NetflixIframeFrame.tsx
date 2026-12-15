import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bookmark,
  Check,
  EyeOff,
  Loader2,
  Maximize,
  Minimize,
  Moon,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
  ShieldOff,
  Subtitles,
  Upload
} from 'lucide-react';
import { activeCueText, formatClock, parseCaptions } from '../captions';
import type { CaptionCue } from '../captions';
import type { ResolvedServerEntry } from '../types';
import { useFilterStatus, useLiveAutoBlur } from './useLiveAutoBlur';

const IFRAME_SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-presentation allow-pointer-lock';
const CAPTION_SIZES = [
  { id: 'small', label: 'Small', scale: 0.8 },
  { id: 'medium', label: 'Medium', scale: 1 },
  { id: 'large', label: 'Large', scale: 1.35 }
] as const;

type CaptionSizeId = (typeof CAPTION_SIZES)[number]['id'];
type MenuName = 'subtitles' | 'shield' | null;

interface LocalCaptionTrack {
  id: string;
  label: string;
  cues: CaptionCue[];
}

interface NetflixIframeFrameProps {
  title: string;
  episodeLabel?: string | null;
  saved: boolean;
  lightsOut: boolean;
  loading: boolean;
  error: string | null;
  activeServer: ResolvedServerEntry | null;
  serverCount: number;
  activeServerIndex: number;
  effectiveSandbox: boolean;
  onClose: () => void;
  onCycleSource: () => void;
  onTogglePopupShield: () => void;
  onToggleSave: () => void;
  onToggleLightsOut: () => void;
}

export function NetflixIframeFrame({
  title,
  episodeLabel,
  saved,
  lightsOut,
  loading,
  error,
  activeServer,
  serverCount,
  activeServerIndex,
  effectiveSandbox,
  onClose,
  onCycleSource,
  onTogglePopupShield,
  onToggleSave,
  onToggleLightsOut
}: NetflixIframeFrameProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const menuAnchorRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [blurred, setBlurred] = useState(false);
  const [autoBlur, setAutoBlur] = useState(false);
  const [menu, setMenu] = useState<MenuName>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [sourceToast, setSourceToast] = useState<string | null>(null);

  const [captionTracks, setCaptionTracks] = useState<LocalCaptionTrack[]>([]);
  const [activeCaptionId, setActiveCaptionId] = useState<string | null>(null);
  const [captionStatus, setCaptionStatus] = useState<string | null>(null);
  const [captionSize, setCaptionSize] = useState<CaptionSizeId>('medium');
  const [captionBgOpacity, setCaptionBgOpacity] = useState(0.5);
  const [captionTime, setCaptionTime] = useState(0);
  const [captionRunning, setCaptionRunning] = useState(false);

  const { bridge, status, setStatus } = useFilterStatus();
  const liveFlagged = useLiveAutoBlur({
    active: autoBlur && !loading && !error && Boolean(activeServer),
    getTarget: () => stageRef.current,
    onError: (message) => {
      setAutoBlur(false);
      setStatus({ available: false, state: 'error', message });
    }
  });

  const showBlur = blurred || liveFlagged;

  useEffect(() => {
    if (!bridge?.setMuted) return;
    bridge.setMuted(showBlur).catch(() => undefined);
    return () => {
      if (showBlur) bridge.setMuted?.(false).catch(() => undefined);
    };
  }, [bridge, showBlur]);

  useEffect(() => {
    const onFullscreenChange = () => setFullscreen(document.fullscreenElement === containerRef.current);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuAnchorRef.current && !menuAnchorRef.current.contains(e.target as Node)) {
        setMenu(null);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [menu]);

  useEffect(() => {
    if (!captionRunning || !activeCaptionId) return;
    let lastTick = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const delta = (now - lastTick) / 1000;
      lastTick = now;
      setCaptionTime((prev) => prev + delta);
    }, 200);
    return () => window.clearInterval(timer);
  }, [captionRunning, activeCaptionId]);

  useEffect(
    () => () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    },
    []
  );

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    else el.requestFullscreen?.().catch(() => undefined);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const key = e.key.toLowerCase();
      if (e.key === 'Escape') {
        if (document.fullscreenElement) return;
        e.preventDefault();
        if (menu) setMenu(null);
        else onClose();
      } else if (key === 'h') {
        e.preventDefault();
        setBlurred((v) => !v);
      } else if (key === 'f') {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menu, onClose, toggleFullscreen]);

  const handleCycleSource = () => {
    if (serverCount < 2) return;
    onCycleSource();
    const nextIndex = (activeServerIndex + 1) % serverCount;
    setSourceToast(`Switched source (${nextIndex + 1}/${serverCount})`);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setSourceToast(null), 2200);
  };

  const handleLocalCaptionFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const cues = parseCaptions(await file.text());
    const id = `local:${file.name}:${Date.now()}`;
    setCaptionTracks((prev) => [...prev, { id, label: file.name, cues }]);
    setActiveCaptionId(id);
    setCaptionTime(0);
    setCaptionRunning(cues.length > 0);
    setCaptionStatus(cues.length ? null : 'No cues found in that file.');
  };

  const shiftCaptionTime = (delta: number) => {
    setCaptionTime((prev) => Math.max(0, prev + delta));
  };

  const activeCues = useMemo(
    () => captionTracks.find((track) => track.id === activeCaptionId)?.cues || [],
    [captionTracks, activeCaptionId]
  );
  const captionText = activeCaptionId ? activeCueText(activeCues, captionTime) : '';
  const captionScale = CAPTION_SIZES.find((s) => s.id === captionSize)?.scale || 1;
  const shieldActive = autoBlur || effectiveSandbox;

  return (
    <div ref={containerRef} className={`nfi${fullscreen ? ' fullscreen' : ''}`}>
      <div className="nfi-top" ref={menuAnchorRef}>
        <button type="button" className="nfi-back" onClick={onClose} aria-label="Back (Escape)" title="Back (Esc)">
          <ArrowLeft size={24} />
        </button>

        <div className="nfp-title nfi-title">
          <span className="nfp-title-name">{title}</span>
          {episodeLabel ? <span className="nfp-title-ep tabular">{episodeLabel}</span> : null}
        </div>

        <div className="nfi-actions">
          <button
            type="button"
            className={`nfp-pill nfi-pill${blurred ? ' on' : ''}`}
            onClick={() => setBlurred((v) => !v)}
            aria-pressed={blurred}
            title="Blur scene (H)"
          >
            <EyeOff size={16} />
            <span>Blur</span>
          </button>

          <div className="nfp-menu-anchor">
            <button
              type="button"
              className={`nfi-icon${activeCaptionId ? ' active' : ''}`}
              onClick={() => setMenu((m) => (m === 'subtitles' ? null : 'subtitles'))}
              aria-haspopup="menu"
              aria-expanded={menu === 'subtitles'}
              aria-label="Custom subtitles"
              title="Subtitles (.srt / .vtt)"
            >
              <Subtitles size={20} />
            </button>
            {menu === 'subtitles' ? (
              <div className="nfp-menu nfi-menu" role="menu" aria-label="Custom subtitles">
                <div className="nfp-menu-label">Custom subtitles</div>
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={activeCaptionId === null}
                  className="nfp-menu-item"
                  onClick={() => {
                    setActiveCaptionId(null);
                    setCaptionRunning(false);
                  }}
                >
                  <span>Off</span>
                  {activeCaptionId === null ? <Check size={16} /> : null}
                </button>
                {captionTracks.map((track) => (
                  <button
                    key={track.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={activeCaptionId === track.id}
                    className="nfp-menu-item"
                    onClick={() => {
                      setActiveCaptionId(track.id);
                      setCaptionRunning(true);
                    }}
                  >
                    <span>{track.label}</span>
                    {activeCaptionId === track.id ? <Check size={16} /> : null}
                  </button>
                ))}
                <button
                  type="button"
                  className="nfp-menu-item load"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <span>Load .srt / .vtt file</span>
                  <Upload size={16} />
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".srt,.vtt,text/vtt"
                  hidden
                  onChange={handleLocalCaptionFile}
                />
                {captionStatus ? <div className="nfp-menu-status">{captionStatus}</div> : null}

                {activeCaptionId ? (
                  <>
                    <div className="nfp-menu-label nfp-range-row">
                      <span>Sync clock</span>
                      <span className="tabular">{formatClock(captionTime)}</span>
                    </div>
                    <div className="nfi-sync-row">
                      <button
                        type="button"
                        onClick={() => setCaptionRunning((r) => !r)}
                        title={captionRunning ? 'Pause subtitle clock' : 'Start subtitle clock'}
                      >
                        {captionRunning ? <Pause size={14} /> : <Play size={14} />}
                      </button>
                      <button type="button" onClick={() => shiftCaptionTime(-5)}>
                        -5s
                      </button>
                      <button type="button" onClick={() => shiftCaptionTime(-1)}>
                        -1s
                      </button>
                      <button type="button" onClick={() => shiftCaptionTime(1)}>
                        +1s
                      </button>
                      <button type="button" onClick={() => shiftCaptionTime(5)}>
                        +5s
                      </button>
                      <button type="button" onClick={() => setCaptionTime(0)} title="Reset to 0:00">
                        <RotateCcw size={13} />
                      </button>
                    </div>
                  </>
                ) : null}

                <div className="nfp-menu-label">Text size</div>
                <div className="nfp-segmented" role="radiogroup" aria-label="Subtitle text size">
                  {CAPTION_SIZES.map((size) => (
                    <button
                      key={size.id}
                      type="button"
                      role="radio"
                      aria-checked={captionSize === size.id}
                      onClick={() => setCaptionSize(size.id)}
                    >
                      {size.label}
                    </button>
                  ))}
                </div>
                <label className="nfp-menu-label nfp-range-row">
                  <span>Background</span>
                  <span className="tabular">{Math.round(captionBgOpacity * 100)}%</span>
                </label>
                <input
                  type="range"
                  className="nfp-menu-range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={captionBgOpacity}
                  onChange={(e) => setCaptionBgOpacity(Number(e.target.value))}
                  aria-label="Subtitle background opacity"
                />
              </div>
            ) : null}
          </div>

          <div className="nfp-menu-anchor">
            <button
              type="button"
              className={`nfi-icon${shieldActive ? ' active' : ''}`}
              onClick={() => setMenu((m) => (m === 'shield' ? null : 'shield'))}
              aria-haspopup="menu"
              aria-expanded={menu === 'shield'}
              aria-label="Shield and Clean Mode"
              title="Shield / Clean Mode"
            >
              {shieldActive ? <ShieldCheck size={20} /> : <ShieldOff size={20} />}
            </button>
            {menu === 'shield' ? (
              <div className="nfp-menu nfp-filter-menu nfi-menu" role="menu" aria-label="Shield and Clean Mode">
                <div className="nfp-menu-label">Clean Mode scanner</div>
                <div className={`nfp-filter-status ${status.state}`}>{status.message}</div>
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={autoBlur}
                  className="nfp-menu-item"
                  disabled={!status.available}
                  onClick={() => setAutoBlur((v) => !v)}
                >
                  <span>
                    Live Auto-Blur
                    <small>Scans the player box every 0.4s in Electron</small>
                  </span>
                  {autoBlur ? <Check size={16} /> : null}
                </button>
                <div className="nfp-menu-label">Embed sandbox</div>
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={effectiveSandbox}
                  className="nfp-menu-item"
                  onClick={onTogglePopupShield}
                >
                  <span>
                    Popup Shield
                    <small>{effectiveSandbox ? 'Sandbox active' : 'Sandbox disabled'}</small>
                  </span>
                  {effectiveSandbox ? <Check size={16} /> : null}
                </button>
              </div>
            ) : null}
          </div>

          <button
            type="button"
            className="nfi-icon"
            onClick={handleCycleSource}
            disabled={serverCount < 2}
            aria-label="Switch source"
            title={
              activeServer
                ? `Switch source (${activeServerIndex + 1}/${Math.max(1, serverCount)} · ${activeServer.name})`
                : 'Switch source'
            }
          >
            <RefreshCw size={18} />
          </button>

          <button
            type="button"
            className="nfi-icon"
            onClick={onToggleLightsOut}
            aria-pressed={lightsOut}
            aria-label={lightsOut ? 'Turn theater lights up' : 'Dim theater lights'}
            title={lightsOut ? 'Lights up' : 'Lights out'}
          >
            <Moon size={18} />
          </button>

          <button
            type="button"
            className="nfi-icon"
            onClick={onToggleSave}
            aria-pressed={saved}
            aria-label={saved ? 'Remove from watchlist' : 'Add to watchlist'}
            title={saved ? 'Saved in My List' : 'Add to My List'}
          >
            <Bookmark size={18} fill={saved ? 'currentColor' : 'none'} />
          </button>

          <button
            type="button"
            className="nfi-icon"
            onClick={toggleFullscreen}
            aria-label={fullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
            title={fullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
          >
            {fullscreen ? <Minimize size={19} /> : <Maximize size={19} />}
          </button>
        </div>
      </div>

      <div ref={stageRef} className="nfi-stage">
        {loading ? (
          <div className="player-placeholder">
            <Loader2 size={28} className="spin" />
            <div>Starting playback...</div>
          </div>
        ) : error ? (
          <div className="player-placeholder">
            <AlertCircle size={28} />
            <div>{error}</div>
          </div>
        ) : activeServer ? (
          <iframe
            key={`${activeServer.url}:${effectiveSandbox ? 'shielded' : 'open'}`}
            src={activeServer.url}
            title={`${title} — ${activeServer.name}`}
            width="100%"
            height="100%"
            frameBorder="0"
            allowFullScreen
            allow="encrypted-media; autoplay *; fullscreen *"
            referrerPolicy={activeServer.referrer || 'no-referrer'}
            sandbox={effectiveSandbox ? IFRAME_SANDBOX : undefined}
            className={`player-iframe${showBlur ? ' blurred' : ''}`}
          />
        ) : (
          <div className="player-placeholder">
            <Server size={28} />
            <div>No playback source available.</div>
          </div>
        )}

        {showBlur ? (
          <div className="nfi-blur-veil" aria-live="polite">
            <div className="nfi-blur-chip">
              <EyeOff size={16} />
              <span>
                {liveFlagged && !blurred
                  ? bridge
                    ? 'Auto-blurred & muted by Clean Mode'
                    : 'Auto-blurred by Clean Mode'
                  : 'Scene blurred · Press H to reveal'}
              </span>
              {blurred ? (
                <button type="button" onClick={() => setBlurred(false)}>
                  Reveal
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {captionText ? (
          <div className="nfp-captions nfi-captions" aria-live="polite">
            <span
              style={{
                fontSize: `calc(clamp(16px, 2.2vw, 30px) * ${captionScale})`,
                backgroundColor: `rgba(0, 0, 0, ${captionBgOpacity})`
              }}
            >
              {captionText}
            </span>
          </div>
        ) : null}

        {sourceToast ? (
          <div className="nfi-source-toast" role="status">
            {sourceToast}
            {activeServer ? ` · ${activeServer.name}` : ''}
          </div>
        ) : null}
      </div>
    </div>
  );
}
