import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, PointerEvent as ReactPointerEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  EyeOff,
  FastForward,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Settings2,
  ShieldCheck,
  Subtitles,
  Upload,
  X,
  Volume1,
  Volume2,
  VolumeX
} from 'lucide-react';
import { activeCueText, formatClock, parseCaptions } from '../captions';
import type { CaptionCue } from '../captions';
import { enterImmersiveFullscreen, exitImmersiveFullscreen, isFullscreenActive } from '../capacitor';
import type { SubtitleTrack, VideoStream } from '../types';
import { useContentFilter } from './useContentFilter';

interface NetflixPlayerProps {
  contentKey: string;
  title: string;
  episodeLabel?: string | null;
  nextEpisodeLabel?: string | null;
  streams: VideoStream[];
  subtitles: SubtitleTrack[];
  poster?: string | null;
  startAt?: number;
  onProgress: (currentTime: number, duration: number) => void;
  onNextEpisode?: () => void;
  onClose: () => void;
}

type MenuName = 'subtitles' | 'quality' | 'filter' | null;

interface CaptionOption {
  id: string;
  label: string;
  cues: CaptionCue[] | null;
  url?: string;
}

const IDLE_HIDE_MS = 3000;
const SEEK_STEP_SECONDS = 10;
const SKIP_SECONDS = 30;
const PROGRESS_SAVE_INTERVAL_MS = 4000;
const CAPTION_SIZES = [
  { id: 'small', label: 'Small', scale: 0.8 },
  { id: 'medium', label: 'Medium', scale: 1 },
  { id: 'large', label: 'Large', scale: 1.35 }
] as const;
type CaptionSizeId = (typeof CAPTION_SIZES)[number]['id'];

function bufferedEndAround(video: HTMLVideoElement): number {
  const { buffered, currentTime } = video;
  for (let i = 0; i < buffered.length; i += 1) {
    if (buffered.start(i) <= currentTime + 0.5 && buffered.end(i) >= currentTime) {
      return buffered.end(i);
    }
  }
  return buffered.length > 0 ? buffered.end(buffered.length - 1) : 0;
}

function qualityLabel(stream: VideoStream): string {
  if (stream.height) return `${stream.height}p`;
  return stream.label || stream.format || 'Source';
}

export function NetflixPlayer({
  contentKey,
  title,
  episodeLabel,
  nextEpisodeLabel,
  streams,
  subtitles,
  poster,
  startAt = 0,
  onProgress,
  onNextEpisode,
  onClose
}: NetflixPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scrubberRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const lastSavedAtRef = useRef(0);
  const pendingSeekRef = useRef<number>(startAt);
  const resumePlayRef = useRef(true);
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;

  const [streamIndex, setStreamIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [menu, setMenu] = useState<MenuName>(null);
  const [blurred, setBlurred] = useState(false);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const [dragRatio, setDragRatio] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [captionOptions, setCaptionOptions] = useState<CaptionOption[]>(() =>
    subtitles.map((track, idx) => ({
      id: `track:${idx}`,
      label: track.label || track.lang || `Track ${idx + 1}`,
      cues: null,
      url: track.url
    }))
  );
  const [activeCaptionId, setActiveCaptionId] = useState<string | null>(null);
  const [captionStatus, setCaptionStatus] = useState<string | null>(null);
  const [captionSize, setCaptionSize] = useState<CaptionSizeId>('medium');
  const [captionBgOpacity, setCaptionBgOpacity] = useState(0.5);

  const activeStream = streams[streamIndex] || null;

  const saveProgress = useCallback((force: boolean) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;
    const now = Date.now();
    if (!force && now - lastSavedAtRef.current < PROGRESS_SAVE_INTERVAL_MS) return;
    lastSavedAtRef.current = now;
    onProgressRef.current(video.currentTime, video.duration);
  }, []);

  useEffect(() => () => saveProgress(true), [saveProgress]);

  const pokeControls = useCallback(() => {
    setControlsVisible(true);
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => {
      const video = videoRef.current;
      if (video && !video.paused) setControlsVisible(false);
    }, IDLE_HIDE_MS);
  }, []);

  useEffect(() => {
    pokeControls();
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [pokeControls]);

  useEffect(() => {
    if (!playing || menu) setControlsVisible(true);
    else pokeControls();
  }, [playing, menu, pokeControls]);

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

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) video.play().catch(() => undefined);
    else video.pause();
  }, []);

  const seekTo = useCallback((time: number) => {
    const video = videoRef.current;
    if (!video) return;
    const max = Number.isFinite(video.duration) ? video.duration : time;
    video.currentTime = Math.max(0, Math.min(max, time));
    setCurrentTime(video.currentTime);
  }, []);

  const seekBy = useCallback(
    (delta: number) => {
      const video = videoRef.current;
      if (!video) return;
      seekTo(video.currentTime + delta);
    },
    [seekTo]
  );

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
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

  const filter = useContentFilter({ videoRef, contentKey, currentTime, playing, seekTo });
  const scanning = filter.preScan.running;
  const showBlur = !scanning && (blurred || filter.shouldBlur);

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
        return;
      }
      if (e.code === 'Space' || key === 'k') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekBy(SEEK_STEP_SECONDS);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekBy(-SEEK_STEP_SECONDS);
      } else if (key === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (key === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (key === 'h') {
        e.preventDefault();
        setBlurred((v) => !v);
      } else {
        return;
      }
      pokeControls();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menu, onClose, pokeControls, seekBy, toggleFullscreen, toggleMute, togglePlay]);

  const handleLoadedMetadata = () => {
    const video = videoRef.current;
    if (!video) return;
    setDuration(video.duration || 0);
    const target = pendingSeekRef.current;
    if (target > 0 && Number.isFinite(video.duration) && target < video.duration - 5) {
      video.currentTime = target;
    }
    pendingSeekRef.current = 0;
    if (resumePlayRef.current) video.play().catch(() => undefined);
  };

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;
    setCurrentTime(video.currentTime);
    setBufferedEnd(bufferedEndAround(video));
    saveProgress(false);
  };

  const handleVideoError = () => {
    if (streamIndex + 1 < streams.length) {
      pendingSeekRef.current = videoRef.current?.currentTime || pendingSeekRef.current;
      setStreamIndex((idx) => idx + 1);
      return;
    }
    setError('This browser could not decode any of the available streams.');
  };

  const selectQuality = (idx: number) => {
    const video = videoRef.current;
    if (video) {
      pendingSeekRef.current = video.currentTime;
      resumePlayRef.current = !video.paused;
    }
    setError(null);
    setWaiting(true);
    setStreamIndex(idx);
    setMenu(null);
  };

  const selectCaption = async (id: string | null) => {
    setActiveCaptionId(id);
    setCaptionStatus(null);
    if (!id) return;
    const option = captionOptions.find((opt) => opt.id === id);
    if (!option || option.cues || !option.url) return;
    setCaptionStatus('Loading subtitles...');
    try {
      const response = await fetch(option.url);
      if (!response.ok) throw new Error(String(response.status));
      const cues = parseCaptions(await response.text());
      setCaptionOptions((prev) => prev.map((opt) => (opt.id === id ? { ...opt, cues } : opt)));
      setCaptionStatus(cues.length ? null : 'No cues found in this track.');
    } catch {
      setCaptionStatus('Could not load this subtitle track.');
    }
  };

  const handleLocalCaptionFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const cues = parseCaptions(await file.text());
    const id = `local:${file.name}:${Date.now()}`;
    setCaptionOptions((prev) => [...prev, { id, label: file.name, cues }]);
    setActiveCaptionId(id);
    setCaptionStatus(cues.length ? null : 'No cues found in that file.');
  };

  const activeCues = useMemo(
    () => captionOptions.find((opt) => opt.id === activeCaptionId)?.cues || [],
    [captionOptions, activeCaptionId]
  );
  const captionText = activeCaptionId ? activeCueText(activeCues, currentTime) : '';
  const captionScale = CAPTION_SIZES.find((s) => s.id === captionSize)?.scale || 1;

  const ratioFromPointer = (clientX: number): number => {
    const rect = scrubberRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const onScrubPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragRatio(ratioFromPointer(e.clientX));
  };

  const onScrubPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const ratio = ratioFromPointer(e.clientX);
    setHoverRatio(ratio);
    if (dragRatio !== null) setDragRatio(ratio);
  };

  const onScrubPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRatio === null) return;
    const ratio = ratioFromPointer(e.clientX);
    setDragRatio(null);
    if (duration > 0) seekTo(ratio * duration);
  };

  const onVolumeChange = (e: ChangeEvent<HTMLInputElement>) => {
    const video = videoRef.current;
    const next = Number(e.target.value);
    if (!video) return;
    video.volume = next;
    video.muted = next === 0;
  };

  const shownRatio = dragRatio ?? (duration > 0 ? currentTime / duration : 0);
  const bufferedRatio = duration > 0 ? Math.min(1, bufferedEnd / duration) : 0;
  const tooltipRatio = dragRatio ?? hoverRatio;
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  const chromeHidden = scanning || (!controlsVisible && playing && !menu);

  return (
    <div
      ref={containerRef}
      className={`nfp${chromeHidden ? ' idle' : ''}${scanning ? ' scanning' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={`Now playing: ${title}`}
      onPointerMove={pokeControls}
      onPointerDown={pokeControls}
    >
      {activeStream && !error ? (
        <video
          key={activeStream.url}
          ref={videoRef}
          className={`nfp-video${showBlur ? ' blurred' : ''}`}
          src={activeStream.url}
          poster={poster || undefined}
          playsInline
          preload="metadata"
          onClick={togglePlay}
          onDoubleClick={toggleFullscreen}
          onLoadedMetadata={handleLoadedMetadata}
          onDurationChange={() => setDuration(videoRef.current?.duration || 0)}
          onTimeUpdate={handleTimeUpdate}
          onProgress={() => videoRef.current && setBufferedEnd(bufferedEndAround(videoRef.current))}
          onPlay={() => setPlaying(true)}
          onPause={() => {
            setPlaying(false);
            saveProgress(true);
          }}
          onEnded={() => {
            setPlaying(false);
            saveProgress(true);
            if (onNextEpisode) {
              onNextEpisode();
            }
          }}
          onWaiting={() => setWaiting(true)}
          onPlaying={() => setWaiting(false)}
          onCanPlay={() => setWaiting(false)}
          onVolumeChange={() => {
            const video = videoRef.current;
            if (!video) return;
            setVolume(video.volume);
            setMuted(video.muted);
          }}
          onError={handleVideoError}
        />
      ) : (
        <div className="nfp-error">
          <AlertCircle size={36} />
          <p>{error || 'No playable stream is available for this title.'}</p>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Back to details
          </button>
        </div>
      )}

      {waiting && !error ? (
        <div className="nfp-spinner" aria-hidden="true">
          <Loader2 size={56} className="spin" />
        </div>
      ) : null}

      {captionText && !scanning ? (
        <div className="nfp-captions" aria-live="polite">
          <span
            style={{
              fontSize: `calc(clamp(18px, 2.4vw, 34px) * ${captionScale})`,
              backgroundColor: `rgba(0, 0, 0, ${captionBgOpacity})`
            }}
          >
            {captionText}
          </span>
        </div>
      ) : null}

      {scanning ? (
        <div className="nfp-scan-chip" role="status">
          <Loader2 size={16} className="spin" />
          <span className="tabular">Scanning {Math.round(filter.preScan.progress * 100)}%</span>
          <button type="button" onClick={filter.cancelPreScan}>
            Cancel
          </button>
        </div>
      ) : null}

      <div className="nfp-chrome nfp-top">
        <button type="button" className="nfp-icon" onClick={onClose} aria-label="Back (Escape)" title="Back">
          <ArrowLeft size={30} />
        </button>
        <div className="nfp-title">
          <span className="nfp-title-name">{title}</span>
          {episodeLabel ? <span className="nfp-title-ep tabular">{episodeLabel}</span> : null}
        </div>
        <span className="nfp-top-spacer" />
      </div>

      <div className="nfp-chrome nfp-bottom">
        <div
          ref={scrubberRef}
          className={`nfp-scrubber${dragRatio !== null ? ' dragging' : ''}`}
          role="slider"
          tabIndex={0}
          aria-label="Seek"
          aria-valuemin={0}
          aria-valuemax={Math.floor(duration)}
          aria-valuenow={Math.floor(currentTime)}
          aria-valuetext={`${formatClock(currentTime)} of ${formatClock(duration)}`}
          onPointerDown={onScrubPointerDown}
          onPointerMove={onScrubPointerMove}
          onPointerUp={onScrubPointerUp}
          onPointerLeave={() => setHoverRatio(null)}
        >
          <div className="nfp-scrub-track">
            <div className="nfp-scrub-buffered" style={{ width: `${bufferedRatio * 100}%` }} />
            {hoverRatio !== null ? (
              <div className="nfp-scrub-hover" style={{ width: `${hoverRatio * 100}%` }} />
            ) : null}
            <div className="nfp-scrub-fill" style={{ width: `${shownRatio * 100}%` }} />
          </div>
          <div className="nfp-scrub-thumb" style={{ left: `${shownRatio * 100}%` }} />
          {tooltipRatio !== null && duration > 0 ? (
            <div className="nfp-scrub-tooltip tabular" style={{ left: `${tooltipRatio * 100}%` }}>
              {formatClock(tooltipRatio * duration)}
            </div>
          ) : null}
        </div>

        <div className="nfp-controls">
          <div className="nfp-controls-left">
            <button
              type="button"
              className="nfp-icon"
              onClick={togglePlay}
              aria-label={playing ? 'Pause (Space)' : 'Play (Space)'}
              title={playing ? 'Pause' : 'Play'}
            >
              {playing ? <Pause size={30} fill="currentColor" /> : <Play size={30} fill="currentColor" />}
            </button>
            <button
              type="button"
              className="nfp-icon"
              onClick={() => seekBy(-SEEK_STEP_SECONDS)}
              aria-label="Back 10 seconds"
              title="Back 10s"
            >
              <RotateCcw size={26} />
              <span className="nfp-icon-badge">10</span>
            </button>
            <button
              type="button"
              className="nfp-icon"
              onClick={() => seekBy(SEEK_STEP_SECONDS)}
              aria-label="Forward 10 seconds"
              title="Forward 10s"
            >
              <RotateCw size={26} />
              <span className="nfp-icon-badge">10</span>
            </button>
            <div className="nfp-volume">
              <button
                type="button"
                className="nfp-icon"
                onClick={toggleMute}
                aria-label={muted ? 'Unmute (M)' : 'Mute (M)'}
                title={muted ? 'Unmute' : 'Mute'}
              >
                <VolumeIcon size={28} />
              </button>
              <input
                type="range"
                className="nfp-volume-slider"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                onChange={onVolumeChange}
                aria-label="Volume"
              />
            </div>
            <span className="nfp-time tabular">
              {formatClock(currentTime)} / {formatClock(duration)}
            </span>
          </div>

          <div className="nfp-controls-right">
            <button
              type="button"
              className={`nfp-pill${blurred ? ' on' : ''}`}
              onClick={() => setBlurred((v) => !v)}
              aria-pressed={blurred}
              title="Blur scene (H)"
            >
              <EyeOff size={18} />
              Blur Scene
            </button>
            <button
              type="button"
              className="nfp-pill"
              onClick={() => seekBy(SKIP_SECONDS)}
              title="Skip forward 30 seconds"
            >
              <FastForward size={18} />
              Skip 30s
            </button>

            <div className="nfp-menu-anchor">
              <button
                type="button"
                className={`nfp-icon${activeCaptionId ? ' active' : ''}`}
                onClick={() => setMenu((m) => (m === 'subtitles' ? null : 'subtitles'))}
                aria-haspopup="menu"
                aria-expanded={menu === 'subtitles'}
                aria-label="Subtitles"
                title="Subtitles"
              >
                <Subtitles size={28} />
              </button>
              {menu === 'subtitles' ? (
                <div className="nfp-menu" role="menu" aria-label="Subtitles">
                  <div className="nfp-menu-label">Subtitles</div>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={activeCaptionId === null}
                    className="nfp-menu-item"
                    onClick={() => selectCaption(null)}
                  >
                    <span>Off</span>
                    {activeCaptionId === null ? <Check size={16} /> : null}
                  </button>
                  {captionOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={activeCaptionId === opt.id}
                      className="nfp-menu-item"
                      onClick={() => selectCaption(opt.id)}
                    >
                      <span>{opt.label}</span>
                      {activeCaptionId === opt.id ? <Check size={16} /> : null}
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
                className={`nfp-icon${filter.autoBlur || filter.localRanges.length || filter.sharedRanges.length ? ' active' : ''}`}
                onClick={() => setMenu((m) => (m === 'filter' ? null : 'filter'))}
                aria-haspopup="menu"
                aria-expanded={menu === 'filter'}
                aria-label="Content filter"
                title="Content filter"
              >
                <ShieldCheck size={28} />
              </button>
              {menu === 'filter' ? (
                <div className="nfp-menu nfp-filter-menu" role="menu" aria-label="Content filter">
                  <div className="nfp-menu-label">Scene scanner</div>
                  <div className={`nfp-filter-status ${filter.status.state}`}>{filter.status.message}</div>
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={filter.autoBlur}
                    className="nfp-menu-item"
                    disabled={!filter.status.available}
                    onClick={() => filter.setAutoBlur(!filter.autoBlur)}
                  >
                    <span>
                      Live Auto-Blur
                      <small>Checks the frame every 0.4s while playing</small>
                    </span>
                    {filter.autoBlur ? <Check size={16} /> : null}
                  </button>
                  <button
                    type="button"
                    className="nfp-menu-item"
                    disabled={!filter.status.available || scanning}
                    onClick={() => {
                      setMenu(null);
                      filter.startPreScan();
                    }}
                  >
                    <span>
                      Pre-Scan this video
                      <small>Steps through every 2s and adds blur ranges</small>
                    </span>
                  </button>
                  {filter.preScan.message ? <div className="nfp-menu-status">{filter.preScan.message}</div> : null}

                  <div className="nfp-menu-label">Skip ranges</div>
                  <div className="nfp-segmented nfp-mark-row">
                    <button type="button" onClick={filter.markStart}>
                      {filter.pendingStart === null ? 'Mark Start' : `Start ${formatClock(filter.pendingStart)}`}
                    </button>
                    <button type="button" onClick={filter.markEnd} disabled={filter.pendingStart === null}>
                      Mark End
                    </button>
                  </div>
                  {filter.localRanges.length || filter.sharedRanges.length ? (
                    <ul className="nfp-range-list">
                      {filter.localRanges.map((range) => (
                        <li key={`local:${range.action}:${range.start}`}>
                          <span className={`nfp-range-tag ${range.action}`}>{range.action}</span>
                          <span className="tabular">
                            {formatClock(range.start)} - {formatClock(range.end)}
                          </span>
                          <button
                            type="button"
                            className="nfp-range-remove"
                            onClick={() => filter.removeRange(range)}
                            aria-label={`Remove ${range.action} range at ${formatClock(range.start)}`}
                          >
                            <X size={14} />
                          </button>
                        </li>
                      ))}
                      {filter.sharedRanges.map((range) => (
                        <li key={`shared:${range.action}:${range.start}`} className="shared">
                          <span className={`nfp-range-tag ${range.action}`}>{range.action}</span>
                          <span className="tabular">
                            {formatClock(range.start)} - {formatClock(range.end)}
                          </span>
                          <small>skips.json</small>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="nfp-menu-status">No ranges for this title yet.</div>
                  )}
                  <button type="button" className="nfp-menu-item load" onClick={filter.exportSkips}>
                    <span>Export skips.json</span>
                    <Upload size={16} />
                  </button>
                  {filter.exportMessage ? <div className="nfp-menu-status">{filter.exportMessage}</div> : null}
                </div>
              ) : null}
            </div>

            <div className="nfp-menu-anchor">
              <button
                type="button"
                className="nfp-icon"
                onClick={() => setMenu((m) => (m === 'quality' ? null : 'quality'))}
                aria-haspopup="menu"
                aria-expanded={menu === 'quality'}
                aria-label="Quality"
                title="Quality"
                disabled={streams.length < 2}
              >
                <Settings2 size={28} />
              </button>
              {menu === 'quality' ? (
                <div className="nfp-menu" role="menu" aria-label="Quality">
                  <div className="nfp-menu-label">Quality</div>
                  {streams.map((stream, idx) => (
                    <button
                      key={stream.url}
                      type="button"
                      role="menuitemradio"
                      aria-checked={idx === streamIndex}
                      className="nfp-menu-item"
                      onClick={() => selectQuality(idx)}
                    >
                      <span>
                        {qualityLabel(stream)}
                        <small>{stream.format}</small>
                      </span>
                      {idx === streamIndex ? <Check size={16} /> : null}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            {nextEpisodeLabel && onNextEpisode ? (
              <button
                type="button"
                className="nfp-pill"
                onClick={onNextEpisode}
                aria-label={`Play next episode ${nextEpisodeLabel}`}
                title={`Next episode (${nextEpisodeLabel})`}
              >
                <FastForward size={18} />
                <span>Next {nextEpisodeLabel}</span>
              </button>
            ) : null}

            <button
              type="button"
              className="nfp-icon"
              onClick={toggleFullscreen}
              aria-label={fullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
              title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            >
              {fullscreen ? <Minimize size={28} /> : <Maximize size={28} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default NetflixPlayer;
