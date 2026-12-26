import { useCallback, useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  Radio,
  RefreshCw,
  SkipForward,
  Star,
  Volume2,
  VolumeX,
  X
} from 'lucide-react';
import { isStaticMode } from '../api';
import { enterImmersiveFullscreen, exitImmersiveFullscreen, isFullscreenActive } from '../capacitor';
import { buildLiveProxiedUrl } from '../storage';
import type { LiveChannel } from '../types';

interface LiveChannelModalProps {
  channel: LiveChannel;
  favorite: boolean;
  liveProxyUrl?: string;
  canPrev?: boolean;
  canNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  onOpenSettings?: () => void;
  onToggleFavorite: (channel: LiveChannel) => void;
  onClose: () => void;
}

interface QualityLevelItem {
  index: number;
  label: string;
}

const CONNECT_TIMEOUT_MS = 9000;

function isDirectProgressiveMedia(url: string): boolean {
  return /\.(mp4|webm|ogg|ogv)(\?|$)/i.test(url);
}

function channelMonogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase() || 'TV';
}

export function LiveChannelModal({
  channel,
  favorite,
  liveProxyUrl = '',
  canPrev = false,
  canNext = false,
  onPrev,
  onNext,
  onOpenSettings,
  onToggleFavorite,
  onClose
}: LiveChannelModalProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const triedFeedsRef = useRef<Set<number>>(new Set([0]));

  const [streamIndex, setStreamIndex] = useState(0);
  const [useProxy, setUseProxy] = useState(false);
  const [retryTick, setRetryTick] = useState(0);

  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [logoBroken, setLogoBroken] = useState(false);

  const [levels, setLevels] = useState<QualityLevelItem[]>([]);
  const [selectedLevel, setSelectedLevel] = useState(-1);

  const activeStream = channel.streams[streamIndex] || channel.streams[0] || null;
  const proxiedUrl = activeStream ? buildLiveProxiedUrl(activeStream.url, liveProxyUrl, isStaticMode) : null;
  const isHttpsPage = typeof window !== 'undefined' && window.location.protocol === 'https:';
  const requiresProxyForMixedContent = Boolean(activeStream && isHttpsPage && !activeStream.https);
  const effectiveUseProxy = Boolean(proxiedUrl && (useProxy || requiresProxyForMixedContent));
  const playbackUrl = activeStream ? (effectiveUseProxy && proxiedUrl ? proxiedUrl : activeStream.url) : '';

  useEffect(() => {
    triedFeedsRef.current = new Set([0]);
    setStreamIndex(0);
    setUseProxy(false);
    setRetryTick(0);
    setError(null);
    setStatusNote(null);
    setBuffering(true);
    setPlaying(false);
    setLevels([]);
    setSelectedLevel(-1);
    setLogoBroken(false);
  }, [channel.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === '[' && canPrev && onPrev) {
        e.preventDefault();
        onPrev();
      } else if (e.key === ']' && canNext && onNext) {
        e.preventDefault();
        onNext();
      } else if ((e.key === 'm' || e.key === 'M') && videoRef.current) {
        const nextMuted = !videoRef.current.muted;
        videoRef.current.muted = nextMuted;
        setMuted(nextMuted);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, canPrev, canNext, onPrev, onNext]);

  useEffect(() => {
    const onFsChange = () => setFullscreen(isFullscreenActive(stageRef.current));
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !playbackUrl) return;

    let disposed = false;
    let connected = false;
    let failed = false;
    setError(null);
    setBuffering(true);
    setLevels([]);
    setSelectedLevel(-1);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const cleanupMedia = () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      video.pause();
      video.removeAttribute('src');
      video.load();
    };

    const failStream = (msg: string, allowProxyFallback: boolean) => {
      if (disposed || failed) return;
      failed = true;
      window.clearTimeout(connectWatchdog);
      cleanupMedia();

      if (allowProxyFallback && proxiedUrl && !effectiveUseProxy) {
        setStatusNote(liveProxyUrl ? 'Retrying via stream proxy...' : 'Retrying via local relay...');
        setUseProxy(true);
        return;
      }

      if (channel.streams.length > 1) {
        for (let idx = 0; idx < channel.streams.length; idx += 1) {
          if (!triedFeedsRef.current.has(idx)) {
            triedFeedsRef.current.add(idx);
            setStatusNote(`Feed ${streamIndex + 1} unavailable — trying Feed ${idx + 1}...`);
            setUseProxy(false);
            setStreamIndex(idx);
            return;
          }
        }
      }

      setStatusNote(null);
      setBuffering(false);
      setPlaying(false);
      setError(msg);
    };

    if (requiresProxyForMixedContent && !proxiedUrl) {
      failStream(
        'This feed uses plain HTTP, which browsers block on HTTPS pages. Configure a Cloudflare Worker Stream Proxy in Settings to play HTTP feeds.',
        false
      );
      return () => {
        disposed = true;
      };
    }

    const connectWatchdog = window.setTimeout(() => {
      if (!connected && !disposed) {
        failStream(
          'Connection timed out. This public broadcast feed may be offline, geo-restricted, or blocking browser playback.',
          true
        );
      }
    }, CONNECT_TIMEOUT_MS);

    const startPlayback = () => {
      if (disposed) return;
      video.play().catch(() => {
        if (!disposed) {
          video.muted = true;
          setMuted(true);
          video.play().catch(() => undefined);
        }
      });
    };

    const useHlsEngine = Hls.isSupported() && !isDirectProgressiveMedia(activeStream?.url || '');

    if (useHlsEngine) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
        backBufferLength: 30,
        manifestLoadingTimeOut: 7500,
        manifestLoadingMaxRetry: 1,
        levelLoadingTimeOut: 7500,
        levelLoadingMaxRetry: 1,
        fragLoadingTimeOut: 8500,
        fragLoadingMaxRetry: 1
      });
      hlsRef.current = hls;

      hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
        if (disposed) return;
        const parsedLevels = (data.levels || [])
          .map((lvl, idx) => ({
            index: idx,
            label: lvl.height ? `${lvl.height}p` : lvl.bitrate ? `${Math.round(lvl.bitrate / 1000)}k` : `Level ${idx + 1}`
          }))
          .filter((item, idx, arr) => arr.findIndex((other) => other.label === item.label) === idx);
        setLevels(parsedLevels);
        startPlayback();
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal || disposed) return;
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
          return;
        }
        failStream(
          data.type === Hls.ErrorTypes.NETWORK_ERROR
            ? 'This public feed could not be reached in the browser (offline, geo-restricted, or missing CORS headers).'
            : 'Unable to decode this live stream.',
          data.type === Hls.ErrorTypes.NETWORK_ERROR
        );
      });

      hls.loadSource(playbackUrl);
      hls.attachMedia(video);
    } else {
      video.src = playbackUrl;
      video.load();
      startPlayback();
    }

    const markConnected = () => {
      if (disposed) return;
      connected = true;
      window.clearTimeout(connectWatchdog);
      setStatusNote(null);
      setBuffering(false);
      setError(null);
    };

    const onPlaying = () => {
      markConnected();
      if (!disposed) setPlaying(true);
    };
    const onCanPlay = () => {
      markConnected();
    };
    const onPause = () => {
      if (!disposed) setPlaying(false);
    };
    const onWaiting = () => {
      if (!disposed && !failed) setBuffering(true);
    };
    const onVideoError = () => {
      if (hlsRef.current) return;
      failStream('This channel stream failed to load. Try another feed or switch to the next channel.', true);
    };

    video.addEventListener('playing', onPlaying);
    video.addEventListener('canplay', onCanPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('error', onVideoError);

    return () => {
      disposed = true;
      window.clearTimeout(connectWatchdog);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('canplay', onCanPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('error', onVideoError);
      cleanupMedia();
    };
  }, [
    playbackUrl,
    activeStream?.url,
    proxiedUrl,
    effectiveUseProxy,
    requiresProxyForMixedContent,
    liveProxyUrl,
    retryTick,
    channel.streams.length,
    streamIndex
  ]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, []);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
  }, []);

  const handleVolumeChange = useCallback((nextVal: number) => {
    const clamped = Math.max(0, Math.min(1, nextVal));
    setVolume(clamped);
    const video = videoRef.current;
    if (!video) return;
    video.volume = clamped;
    video.muted = clamped === 0;
    setMuted(clamped === 0);
  }, []);

  const handleQualityChange = useCallback((levelIdx: number) => {
    setSelectedLevel(levelIdx);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = levelIdx;
    }
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (isFullscreenActive(stageRef.current)) {
      exitImmersiveFullscreen();
    } else {
      enterImmersiveFullscreen(stageRef.current);
    }
  }, []);

  const togglePip = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      undefined;
    }
  }, []);

  const tryNextFeed = useCallback(() => {
    if (channel.streams.length <= 1) return;
    const nextIdx = (streamIndex + 1) % channel.streams.length;
    triedFeedsRef.current.add(nextIdx);
    setUseProxy(false);
    setStatusNote(null);
    setStreamIndex(nextIdx);
  }, [channel.streams.length, streamIndex]);

  const handleManualRetry = useCallback(() => {
    triedFeedsRef.current = new Set([streamIndex]);
    setUseProxy(false);
    setStatusNote(null);
    setRetryTick((v) => v + 1);
  }, [streamIndex]);

  const pipSupported = typeof document !== 'undefined' && Boolean(document.pictureInPictureEnabled);

  return (
    <div
      className="modal-backdrop live-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Live channel: ${channel.name}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="live-modal">
        <div className="live-modal-top">
          <div className="live-modal-identity">
            <div className="live-modal-logo">
              {channel.logoUrl && !logoBroken ? (
                <img src={channel.logoUrl} alt="" onError={() => setLogoBroken(true)} />
              ) : (
                <span>{channelMonogram(channel.name)}</span>
              )}
            </div>
            <div className="live-modal-titles">
              <div className="live-modal-title-row">
                <h2>{channel.name}</h2>
                <span className="live-pill-badge">
                  <span className="live-pill-dot" />
                  LIVE
                </span>
                {activeStream?.quality ? (
                  <span className="live-meta-chip tabular">{activeStream.quality}</span>
                ) : null}
                {effectiveUseProxy ? (
                  <span className="live-meta-chip">{liveProxyUrl ? 'Proxy' : 'Relay'}</span>
                ) : null}
              </div>
              <div className="live-modal-sub">
                <span>{channel.countryName}</span>
                {channel.categories.length > 0 ? (
                  <span> · {channel.categories.slice(0, 2).join(', ')}</span>
                ) : null}
                {channel.network ? <span> · {channel.network}</span> : null}
              </div>
            </div>
          </div>

          <div className="live-modal-top-actions">
            {canPrev && onPrev ? (
              <button
                type="button"
                className="icon-btn"
                aria-label="Previous channel"
                title="Previous channel ([)"
                onClick={onPrev}
              >
                <ChevronLeft size={18} />
              </button>
            ) : null}
            {canNext && onNext ? (
              <button
                type="button"
                className="icon-btn"
                aria-label="Next channel"
                title="Next channel (])"
                onClick={onNext}
              >
                <ChevronRight size={18} />
              </button>
            ) : null}
            <button
              type="button"
              className={`icon-btn${favorite ? ' live-fav-active' : ''}`}
              aria-label={favorite ? `Remove ${channel.name} from favorites` : `Favorite ${channel.name}`}
              aria-pressed={favorite}
              title={favorite ? 'Favorited' : 'Add to favorites'}
              onClick={() => onToggleFavorite(channel)}
            >
              <Star size={17} fill={favorite ? 'currentColor' : 'none'} />
            </button>
            <button type="button" className="icon-btn" aria-label="Close live player" title="Close (Esc)" onClick={onClose}>
              <X size={18} />
            </button>
          </div>
        </div>

        <div ref={stageRef} className="live-player-stage">
          <video
            ref={videoRef}
            className="live-video"
            playsInline
            autoPlay
            onClick={togglePlay}
          />

          {buffering && !error ? (
            <div className="live-stage-overlay" role="status" aria-label="Connecting to live stream">
              <Loader2 size={32} className="spin" />
              <span>{statusNote || `Connecting to ${channel.name}...`}</span>
            </div>
          ) : null}

          {error ? (
            <div className="live-stage-overlay is-error" role="alert">
              <AlertCircle size={30} />
              <h3>Stream unavailable</h3>
              <p>{error}</p>
              <div className="live-error-actions">
                <button type="button" className="nf-play-btn" onClick={handleManualRetry}>
                  <RefreshCw size={15} />
                  Retry
                </button>
                {channel.streams.length > 1 ? (
                  <button type="button" className="nf-info-btn" onClick={tryNextFeed}>
                    <SkipForward size={15} />
                    Try Feed {((streamIndex + 1) % channel.streams.length) + 1}
                  </button>
                ) : null}
                {canNext && onNext ? (
                  <button type="button" className="nf-info-btn" onClick={onNext}>
                    <ChevronRight size={15} />
                    Next Channel
                  </button>
                ) : null}
                {isStaticMode && !liveProxyUrl && onOpenSettings ? (
                  <button
                    type="button"
                    className="nf-ghost-btn"
                    onClick={() => {
                      onClose();
                      onOpenSettings();
                    }}
                  >
                    Configure Proxy
                  </button>
                ) : null}
                {activeStream ? (
                  <a
                    href={activeStream.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="nf-ghost-btn"
                  >
                    <ExternalLink size={15} />
                    Stream URL
                  </a>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="live-player-controls">
            <div className="live-controls-left">
              <button
                type="button"
                className="live-ctrl-btn"
                aria-label={playing ? 'Pause' : 'Play'}
                title={playing ? 'Pause' : 'Play'}
                onClick={togglePlay}
              >
                {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
              </button>

              <button
                type="button"
                className="live-ctrl-btn"
                aria-label={muted ? 'Unmute' : 'Mute'}
                title={muted ? 'Unmute (M)' : 'Mute (M)'}
                onClick={toggleMute}
              >
                {muted || volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>

              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                aria-label="Volume"
                className="live-volume-slider"
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
              />

              <span className="live-status-inline">
                <Radio size={13} />
                <span>{playing ? 'Live' : buffering ? 'Connecting' : 'Paused'}</span>
              </span>
            </div>

            <div className="live-controls-right">
              {channel.streams.length > 1 ? (
                <select
                  aria-label="Select stream feed"
                  className="live-ctrl-select"
                  value={streamIndex}
                  onChange={(e) => {
                    const idx = Number(e.target.value);
                    triedFeedsRef.current.add(idx);
                    setUseProxy(false);
                    setStatusNote(null);
                    setStreamIndex(idx);
                  }}
                >
                  {channel.streams.map((src, idx) => (
                    <option key={src.url} value={idx}>
                      Feed {idx + 1}
                      {src.quality ? ` (${src.quality})` : ''}
                      {!src.https ? ' HTTP' : ''}
                    </option>
                  ))}
                </select>
              ) : null}

              {levels.length > 1 ? (
                <select
                  aria-label="Select video quality"
                  className="live-ctrl-select"
                  value={selectedLevel}
                  onChange={(e) => handleQualityChange(Number(e.target.value))}
                >
                  <option value={-1}>Auto</option>
                  {levels.map((lvl) => (
                    <option key={lvl.index} value={lvl.index}>
                      {lvl.label}
                    </option>
                  ))}
                </select>
              ) : null}

              {pipSupported ? (
                <button
                  type="button"
                  className="live-ctrl-btn"
                  aria-label="Picture in Picture"
                  title="Picture in Picture"
                  onClick={togglePip}
                >
                  <PictureInPicture2 size={17} />
                </button>
              ) : null}

              <button
                type="button"
                className="live-ctrl-btn"
                aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                onClick={toggleFullscreen}
              >
                {fullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default LiveChannelModal;
