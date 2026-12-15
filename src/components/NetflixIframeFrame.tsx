import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bookmark,
  Check,
  ChevronDown,
  EyeOff,
  Film,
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
  SkipForward,
  Sparkles,
  Subtitles,
  Upload
} from 'lucide-react';
import { activeCueText, formatClock, parseCaptions } from '../captions';
import type { CaptionCue } from '../captions';
import { enterImmersiveFullscreen, exitImmersiveFullscreen, isFullscreenActive } from '../capacitor';
import type { ResolvedServerEntry } from '../types';
import { useFilterStatus, useLiveAutoBlur } from './useLiveAutoBlur';

const IFRAME_SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-presentation allow-pointer-lock';
const CAPTION_SIZES = [
  { id: 'small', label: 'Small', scale: 0.8 },
  { id: 'medium', label: 'Medium', scale: 1 },
  { id: 'large', label: 'Large', scale: 1.35 }
] as const;

type CaptionSizeId = (typeof CAPTION_SIZES)[number]['id'];
type MenuName = 'servers' | 'subtitles' | 'clean' | null;

interface LocalCaptionTrack {
  id: string;
  label: string;
  cues: CaptionCue[];
}

export interface ServerOptionItem {
  key: string;
  entry: ResolvedServerEntry;
}

interface NetflixIframeFrameProps {
  title: string;
  episodeLabel?: string | null;
  nextEpisodeLabel?: string | null;
  trailerKey?: string | null;
  trailerMode?: boolean;
  saved: boolean;
  lightsOut: boolean;
  loading: boolean;
  error: string | null;
  activeServer: ResolvedServerEntry | null;
  primaryServers: ServerOptionItem[];
  backupServers: ServerOptionItem[];
  selectedServerKey: string;
  serverCount: number;
  activeServerIndex: number;
  effectiveSandbox: boolean;
  onClose: () => void;
  onSelectServer: (key: string) => void;
  onCycleSource: () => void;
  onRetryPlayer?: () => void;
  onTogglePopupShield: () => void;
  onToggleSave: () => void;
  onToggleLightsOut: () => void;
  onToggleTrailer?: () => void;
  onNextEpisode?: () => void;
}

export function NetflixIframeFrame({
  title,
  episodeLabel,
  nextEpisodeLabel,
  trailerKey,
  trailerMode = false,
  saved,
  lightsOut,
  loading,
  error,
  activeServer,
  primaryServers,
  backupServers,
  selectedServerKey,
  serverCount,
  activeServerIndex,
  effectiveSandbox,
  onClose,
  onSelectServer,
  onCycleSource,
  onRetryPlayer,
  onTogglePopupShield,
  onToggleSave,
  onToggleLightsOut,
  onToggleTrailer,
  onNextEpisode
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
  const isElectron = Boolean(bridge);

  const liveFlagged = useLiveAutoBlur({
    active: isElectron && autoBlur && !trailerMode && !loading && !error && Boolean(activeServer),
    getTarget: () => stageRef.current,
    onError: (message) => {
      setAutoBlur(false);
      setStatus({ available: false, state: 'error', message });
    }
  });

  const showBlur = !trailerMode && (blurred || liveFlagged);

  const cleanIndicator = useMemo(() => {
    if (!status.available) {
      return {
        state: 'missing' as const,
        label: status.state === 'error' ? 'Error' : 'Missing'
      };
    }
    if (liveFlagged) {
      return { state: 'blurred' as const, label: 'Blurred' };
    }
    if (autoBlur) {
      return { state: 'scanning' as const, label: 'Scanning' };
    }
    return { state: 'ready' as const, label: 'Ready' };
  }, [status.available, status.state, liveFlagged, autoBlur]);

  useEffect(() => {
    if (!bridge?.setMuted) return;
    bridge.setMuted(showBlur).catch(() => undefined);
    return () => {
      if (showBlur) bridge.setMuted?.(false).catch(() => undefined);
    };
  }, [bridge, showBlur]);

  useEffect(() => {
    const onFullscreenChange = () => setFullscreen(isFullscreenActive(containerRef.current));
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
      if (isFullscreenActive(containerRef.current)) {
        exitImmersiveFullscreen().catch(() => undefined);
      }
    };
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

  const showToast = useCallback((message: string) => {
    setSourceToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setSourceToast(null), 2200);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (isFullscreenActive()) {
      exitImmersiveFullscreen().catch(() => undefined);
    } else {
      enterImmersiveFullscreen(el).catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const key = e.key.toLowerCase();
      if (e.key === 'Escape') {
        if (isFullscreenActive()) return;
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

  const allServers = useMemo(() => [...primaryServers, ...backupServers], [primaryServers, backupServers]);
  const nextServerEntry = serverCount > 1 ? allServers[(activeServerIndex + 1) % serverCount]?.entry : null;

  const handleSelectServer = (item: ServerOptionItem) => {
    onSelectServer(item.key);
    setMenu(null);
    showToast(`Switched to ${item.entry.name}`);
  };

  const handleCycleSource = () => {
    if (serverCount < 2) return;
    onCycleSource();
    setMenu(null);
    const nextIndex = (activeServerIndex + 1) % serverCount;
    const nextName = allServers[nextIndex]?.entry.name;
    showToast(nextName ? `Switched to ${nextName}` : `Switched server (${nextIndex + 1}/${serverCount})`);
  };

  const handleToggleShield = () => {
    const next = !effectiveSandbox;
    onTogglePopupShield();
    showToast(next ? 'Embed Sandbox enabled' : 'Embed Sandbox disabled');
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
  const captionText = !trailerMode && activeCaptionId ? activeCueText(activeCues, captionTime) : '';
  const captionScale = CAPTION_SIZES.find((s) => s.id === captionSize)?.scale || 1;
  const shieldTooltip = effectiveSandbox
    ? 'Popup Shield (Embed Sandbox): ON — blocks popup windows and redirects. Turn OFF if a server refuses to play.'
    : 'Popup Shield (Embed Sandbox): OFF — embeds run unsandboxed. Turn ON to block popups and redirects.';

  return (
    <div ref={containerRef} className={`nfi${fullscreen ? ' fullscreen' : ''}`}>
      <div className="nfi-top" ref={menuAnchorRef}>
        <div className="nfi-top-left">
          <button
            type="button"
            className="nfi-back-btn"
            onClick={onClose}
            aria-label="Back to catalog (Escape)"
            title="Back (Esc)"
          >
            <ArrowLeft size={18} />
            <span className="nfi-back-label">Back</span>
          </button>

          <div className="nfi-title">
            <span className="nfp-title-name" title={title}>
              {title}
            </span>
            {trailerMode ? (
              <span className="nfi-ep-badge trailer">Trailer</span>
            ) : episodeLabel ? (
              <span className="nfi-ep-badge tabular">{episodeLabel}</span>
            ) : null}
          </div>
        </div>

        <div className="nfi-actions">
          {trailerKey && onToggleTrailer ? (
            <button
              type="button"
              className={`nfi-control-pill nfi-trailer-btn${trailerMode ? ' active' : ''}`}
              onClick={onToggleTrailer}
              aria-pressed={trailerMode}
              title={trailerMode ? 'Return to streaming player' : 'Watch official trailer'}
            >
              {trailerMode ? <Play size={14} fill="currentColor" /> : <Film size={14} />}
              <span>{trailerMode ? 'Back to Stream' : 'Trailer'}</span>
            </button>
          ) : null}

          {!trailerMode ? (
            <>
              <div className="nfp-menu-anchor">
                <button
                  type="button"
                  className={`nfi-control-pill nfi-server-btn${menu === 'servers' ? ' open' : ''}`}
                  onClick={() => setMenu((m) => (m === 'servers' ? null : 'servers'))}
                  disabled={serverCount === 0}
                  aria-haspopup="menu"
                  aria-expanded={menu === 'servers'}
                  aria-label={`Select streaming server. Current: ${activeServer?.name || 'None'}`}
                  title="Choose streaming server"
                >
                  <Server size={14} />
                  <span className="nfi-server-name">{activeServer?.name || 'Servers'}</span>
                  <ChevronDown size={13} className="nfi-chevron" />
                </button>

                {menu === 'servers' ? (
                  <div className="nfp-menu nfi-menu nfi-server-menu" role="menu" aria-label="Streaming servers">
                    {primaryServers.length > 0 ? (
                      <>
                        <div className="nfp-menu-label">Primary servers</div>
                        {primaryServers.map((item) => {
                          const active = item.key === selectedServerKey;
                          return (
                            <button
                              key={item.key}
                              type="button"
                              role="menuitemradio"
                              aria-checked={active}
                              className="nfp-menu-item"
                              onClick={() => handleSelectServer(item)}
                            >
                              <span>{item.entry.name}</span>
                              {active ? <Check size={15} /> : null}
                            </button>
                          );
                        })}
                      </>
                    ) : null}

                    {backupServers.length > 0 ? (
                      <>
                        <div className="nfp-menu-label">Backup servers</div>
                        {backupServers.map((item) => {
                          const active = item.key === selectedServerKey;
                          return (
                            <button
                              key={item.key}
                              type="button"
                              role="menuitemradio"
                              aria-checked={active}
                              className="nfp-menu-item"
                              onClick={() => handleSelectServer(item)}
                            >
                              <span>{item.entry.name}</span>
                              {active ? <Check size={15} /> : null}
                            </button>
                          );
                        })}
                      </>
                    ) : null}

                    {serverCount > 1 ? (
                      <button type="button" className="nfp-menu-item load" onClick={handleCycleSource}>
                        <span>Try another server</span>
                        <RefreshCw size={14} />
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {serverCount > 1 ? (
                <button
                  type="button"
                  className="nfi-control-pill nfi-next-server-btn"
                  onClick={handleCycleSource}
                  title={nextServerEntry ? `Switch to ${nextServerEntry.name}` : 'Try another server'}
                  aria-label={nextServerEntry ? `Try another server (${nextServerEntry.name})` : 'Try another server'}
                >
                  <RefreshCw size={13} />
                  <span className="nfi-try-label">Try another server</span>
                </button>
              ) : null}

              {nextEpisodeLabel && onNextEpisode ? (
                <button
                  type="button"
                  className="nfi-control-pill nfi-next-ep-btn"
                  onClick={onNextEpisode}
                  aria-label={`Play next episode ${nextEpisodeLabel}`}
                  title={`Next episode (${nextEpisodeLabel})`}
                >
                  <SkipForward size={14} />
                  <span className="tabular">Next {nextEpisodeLabel}</span>
                </button>
              ) : null}

              <button
                type="button"
                className={`nfi-control-pill nfi-shield-btn ${effectiveSandbox ? 'on' : 'off'}`}
                onClick={handleToggleShield}
                aria-pressed={effectiveSandbox}
                aria-label={`Popup Shield Embed Sandbox: ${effectiveSandbox ? 'On' : 'Off'}`}
                title={shieldTooltip}
              >
                {effectiveSandbox ? <ShieldCheck size={15} /> : <ShieldOff size={15} />}
                <span className="nfi-shield-label">Embed Sandbox</span>
                <span className="nfi-shield-state">{effectiveSandbox ? 'ON' : 'OFF'}</span>
              </button>

              {isElectron ? (
                <div className="nfp-menu-anchor">
                  <button
                    type="button"
                    className={`nfi-control-pill nfi-clean-btn${autoBlur ? ' active' : ''}`}
                    onClick={() => setMenu((m) => (m === 'clean' ? null : 'clean'))}
                    aria-haspopup="menu"
                    aria-expanded={menu === 'clean'}
                    aria-label={`Clean Mode scanner: ${cleanIndicator.label}`}
                    title={`Clean Mode (${cleanIndicator.label})`}
                  >
                    <span className={`nfi-clean-dot ${cleanIndicator.state}`} aria-hidden="true" />
                    <Sparkles size={14} />
                    <span className="nfi-clean-label">Clean Mode</span>
                    <span className="nfi-clean-state">{cleanIndicator.label}</span>
                  </button>
                  {menu === 'clean' ? (
                    <div className="nfp-menu nfp-filter-menu nfi-menu" role="menu" aria-label="Clean Mode scanner">
                      <div className="nfp-menu-label">
                        <span>Clean Mode scanner</span>
                        <span className={`nfi-clean-pill-badge ${cleanIndicator.state}`}>
                          <span className={`nfi-clean-dot ${cleanIndicator.state}`} aria-hidden="true" />
                          {cleanIndicator.label}
                        </span>
                      </div>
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
                          <small>Scans the player box every 0.4s</small>
                        </span>
                        {autoBlur ? <Check size={16} /> : null}
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <button
                type="button"
                className={`nfi-icon${blurred ? ' active' : ''}`}
                onClick={() => setBlurred((v) => !v)}
                aria-pressed={blurred}
                aria-label={blurred ? 'Reveal blurred scene (H)' : 'Blur scene (H)'}
                title={blurred ? 'Reveal scene (H)' : 'Blur scene (H)'}
              >
                <EyeOff size={18} />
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
                  <Subtitles size={18} />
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
                            aria-label={captionRunning ? 'Pause subtitle clock' : 'Start subtitle clock'}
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
                          <button
                            type="button"
                            onClick={() => setCaptionTime(0)}
                            aria-label="Reset subtitle clock"
                            title="Reset to 0:00"
                          >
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
            </>
          ) : null}

          <button
            type="button"
            className={`nfi-icon${lightsOut ? ' active' : ''}`}
            onClick={onToggleLightsOut}
            aria-pressed={lightsOut}
            aria-label={lightsOut ? 'Turn theater lights up' : 'Dim theater lights'}
            title={lightsOut ? 'Lights up' : 'Lights out'}
          >
            <Moon size={18} />
          </button>

          <button
            type="button"
            className={`nfi-icon${saved ? ' active' : ''}`}
            onClick={onToggleSave}
            aria-pressed={saved}
            aria-label={saved ? 'Remove from My List' : 'Add to My List'}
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
            {fullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
          </button>
        </div>
      </div>

      <div ref={stageRef} className="nfi-stage">
        {trailerMode && trailerKey ? (
          <iframe
            key={`trailer:${trailerKey}`}
            className="player-iframe"
            src={`https://www.youtube.com/embed/${encodeURIComponent(trailerKey)}?autoplay=1&rel=0`}
            title={`${title} official trailer`}
            width="100%"
            height="100%"
            frameBorder="0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            allowFullScreen
          />
        ) : loading ? (
          <div className="player-placeholder">
            <Loader2 size={28} className="spin" />
            <div>Starting playback...</div>
          </div>
        ) : error ? (
          <div className="player-placeholder" role="alert">
            <AlertCircle size={28} />
            <div>{error}</div>
            <div className="player-placeholder-actions">
              {onRetryPlayer ? (
                <button type="button" className="nf-ghost-btn" onClick={onRetryPlayer}>
                  <RefreshCw size={14} />
                  Retry servers
                </button>
              ) : null}
              {serverCount > 1 ? (
                <button type="button" className="nf-play-btn btn-compact" onClick={handleCycleSource}>
                  <Server size={14} />
                  Try another server
                </button>
              ) : null}
            </div>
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
          </div>
        ) : null}
      </div>
    </div>
  );
}
