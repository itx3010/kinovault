import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Film,
  Loader2,
  Maximize2,
  Moon,
  RotateCcw,
  RotateCw,
  Server,
  Settings,
  ShieldCheck,
  ShieldOff,
  Star,
  Tv,
  X
} from 'lucide-react';
import {
  fetchReleaseDetail,
  fetchTmdbDetail,
  fetchWatchDetail,
  resolvePlayerUrls
} from '../api';
import type {
  MovieDetail,
  MovieSummary,
  PlayerResolveResponse,
  ResolvedServerEntry,
  WatchProgress
} from '../types';
import { PosterImage } from './PosterImage';

interface TheaterModalProps {
  movie: MovieSummary;
  saved: boolean;
  savedProgress?: WatchProgress;
  onClose: () => void;
  onToggleSave: (movie: MovieSummary) => void;
  onProgressUpdate: (movie: MovieSummary, currentTime: number, duration: number) => void;
  onSelectRelated: (movie: MovieSummary) => void;
}

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const IFRAME_SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-pointer-lock';

function formatDuration(minutes: number | null): string {
  if (!minutes || minutes <= 0) return 'Feature length';
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
}

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function TheaterModal({
  movie,
  saved,
  savedProgress,
  onClose,
  onToggleSave,
  onProgressUpdate,
  onSelectRelated
}: TheaterModalProps) {
  const isTmdb = movie.source === 'tmdb';
  const mediaType = movie.mediaType === 'tv' ? 'tv' : 'movie';

  const [detail, setDetail] = useState<MovieDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [streamIndex, setStreamIndex] = useState(0);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [speed, setSpeed] = useState(1);
  const [lightsOut, setLightsOut] = useState(false);
  const [resumedFrom, setResumedFrom] = useState<number | null>(null);

  const [season, setSeason] = useState(1);
  const [episode, setEpisode] = useState(1);
  const [sourceMenuOpen, setSourceMenuOpen] = useState(false);
  const [shieldOverrides, setShieldOverrides] = useState<Record<string, boolean>>({});
  const [resolvedPlayer, setResolvedPlayer] = useState<PlayerResolveResponse | null>(null);
  const [playerLoading, setPlayerLoading] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [selectedServerKey, setSelectedServerKey] = useState<string>('primary:0');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const sourceMenuRef = useRef<HTMLDivElement | null>(null);
  const hasRestoredPositionRef = useRef(false);
  const lastSavedAtRef = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setDetail(null);
    setStreamIndex(0);
    setStreamError(null);
    setSpeed(1);
    setResumedFrom(null);
    setSeason(1);
    setEpisode(1);
    setSourceMenuOpen(false);
    setShieldOverrides({});
    setSelectedServerKey('primary:0');
    hasRestoredPositionRef.current = false;

    const loader =
      movie.source === 'archive'
        ? fetchWatchDetail(movie.id, controller.signal)
        : movie.source === 'tmdb'
          ? fetchTmdbDetail(mediaType, movie.id, controller.signal)
          : fetchReleaseDetail(movie.source, movie.id, controller.signal);

    loader
      .then((data) => {
        setDetail(data);
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Unable to load title details.');
        setLoading(false);
      });

    return () => controller.abort();
  }, [movie.id, movie.source, mediaType]);

  useEffect(() => {
    if (!isTmdb) {
      setResolvedPlayer(null);
      setPlayerError(null);
      return;
    }

    const controller = new AbortController();
    setPlayerLoading(true);
    setPlayerError(null);

    resolvePlayerUrls(
      {
        type: mediaType,
        id: movie.id,
        season,
        episode,
        autoplay: true,
        start: 0,
        title: movie.title
      },
      controller.signal
    )
      .then((data) => {
        setResolvedPlayer(data);
        setPlayerLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setPlayerError(err instanceof Error ? err.message : 'Unable to resolve streaming servers.');
        setPlayerLoading(false);
      });

    return () => controller.abort();
  }, [isTmdb, mediaType, movie.id, movie.title, season, episode]);

  useEffect(() => {
    if (!sourceMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (sourceMenuRef.current && !sourceMenuRef.current.contains(e.target as Node)) {
        setSourceMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [sourceMenuOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (sourceMenuOpen) {
          setSourceMenuOpen(false);
          return;
        }
        onClose();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName)) return;

      const video = videoRef.current;
      if (!video) return;

      if (e.code === 'Space' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (video.paused) video.play().catch(() => undefined);
        else video.pause();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        video.currentTime = Math.min(video.duration || Infinity, video.currentTime + 15);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        video.currentTime = Math.max(0, video.currentTime - 15);
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        video.muted = !video.muted;
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => undefined);
        } else {
          video.requestFullscreen?.().catch(() => undefined);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, sourceMenuOpen]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = speed;
    }
  }, [speed, streamIndex]);

  const activeMovie = detail || movie;
  const streams = detail?.streams || [];
  const activeStream = streams[streamIndex] || null;
  const youtubeKey = detail?.youtubeKey || null;

  const activeServer: ResolvedServerEntry | null = useMemo(() => {
    if (!resolvedPlayer) return null;
    const [group, idxStr] = selectedServerKey.split(':');
    const idx = Number(idxStr) || 0;
    if (group === 'backup' && resolvedPlayer.backups[idx]) {
      return resolvedPlayer.backups[idx];
    }
    if (resolvedPlayer.servers[idx]) {
      return resolvedPlayer.servers[idx];
    }
    return resolvedPlayer.servers[0] || resolvedPlayer.backups[0] || null;
  }, [resolvedPlayer, selectedServerKey]);

  const effectiveSandbox = useMemo(() => {
    if (Object.prototype.hasOwnProperty.call(shieldOverrides, selectedServerKey)) {
      return shieldOverrides[selectedServerKey];
    }
    return activeServer?.sandbox ?? true;
  }, [activeServer, selectedServerKey, shieldOverrides]);

  const currentSeasonMeta = useMemo(() => {
    if (!detail?.seasons?.length) return null;
    return detail.seasons.find((s) => s.seasonNumber === season) || null;
  }, [detail?.seasons, season]);

  const totalSeasons = detail?.numberOfSeasons || detail?.seasons?.length || 99;
  const maxEpisodes = currentSeasonMeta?.episodeCount || 999;

  const handleVideoLoadedMetadata = () => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = speed;
    if (
      !hasRestoredPositionRef.current &&
      savedProgress &&
      savedProgress.currentTime >= 10 &&
      video.duration > 30 &&
      savedProgress.currentTime < video.duration - 15
    ) {
      hasRestoredPositionRef.current = true;
      video.currentTime = savedProgress.currentTime;
      setResumedFrom(savedProgress.currentTime);
    }
  };

  const handleVideoTimeUpdate = () => {
    const video = videoRef.current;
    if (!video || !video.duration || Number.isNaN(video.duration)) return;
    const now = Date.now();
    if (now - lastSavedAtRef.current >= 4000) {
      lastSavedAtRef.current = now;
      onProgressUpdate(movie, video.currentTime, video.duration);
    }
  };

  const handleVideoError = () => {
    if (streamIndex + 1 < streams.length) {
      setStreamIndex((prev) => prev + 1);
      setStreamError(null);
      return;
    }
    setStreamError('This browser could not decode the selected stream. Try another stream quality or open the source archive page.');
  };

  const seekBy = (deltaSeconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = Math.max(0, Math.min(video.duration || Infinity, video.currentTime + deltaSeconds));
  };

  const restartFromBeginning = () => {
    const video = videoRef.current;
    if (video) {
      video.currentTime = 0;
      video.play().catch(() => undefined);
    }
    setResumedFrom(null);
  };

  const requestFullscreen = () => {
    const video = videoRef.current;
    if (!video) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    } else {
      video.requestFullscreen?.().catch(() => undefined);
    }
  };

  const togglePopupShield = () => {
    setShieldOverrides((prev) => ({
      ...prev,
      [selectedServerKey]: !effectiveSandbox
    }));
  };

  const selectServer = (key: string) => {
    setSelectedServerKey(key);
    setSourceMenuOpen(false);
  };

  return (
    <div
      className={`modal-backdrop${lightsOut ? ' lights-out' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={`Screening room: ${activeMovie.title}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="theater-modal">
        <div className="theater-header">
          <div className="theater-header-left">
            <span
              className={`hero-badge${
                isTmdb
                  ? mediaType === 'tv'
                    ? ' tv'
                    : ''
                  : activeMovie.playbackType === 'full_movie'
                    ? ''
                    : ' trailer'
              }`}
            >
              {isTmdb ? (
                <>
                  {mediaType === 'tv' ? <Tv size={11} /> : <Film size={11} />}
                  {mediaType === 'tv' ? 'TV Series' : 'Movie'}
                </>
              ) : activeMovie.playbackType === 'full_movie' ? (
                'Full Movie'
              ) : activeMovie.playbackType === 'trailer' ? (
                'Trailer'
              ) : (
                'Details'
              )}
            </span>
            <h2 className="theater-header-title" title={activeMovie.title}>
              {activeMovie.title}
            </h2>
            {isTmdb && mediaType === 'tv' ? (
              <span className="theater-ep-pill tabular">
                S{season} · E{episode}
              </span>
            ) : null}
          </div>

          <div className="theater-header-actions">
            {isTmdb ? (
              <div className="source-menu-anchor" ref={sourceMenuRef}>
                <button
                  type="button"
                  className="icon-btn"
                  aria-haspopup="menu"
                  aria-expanded={sourceMenuOpen}
                  aria-label="Switch stream source and playback settings"
                  title="Switch Source"
                  onClick={() => setSourceMenuOpen((prev) => !prev)}
                >
                  <Settings size={16} />
                </button>

                {sourceMenuOpen ? (
                  <div className="source-popover" role="menu" aria-label="Stream sources and shield">
                    <div className="source-popover-section">
                      <div className="source-popover-label">Sources</div>
                      {(resolvedPlayer?.servers || []).length > 0 ? (
                        resolvedPlayer!.servers.map((srv, idx) => {
                          const key = `primary:${idx}`;
                          const isSelected = selectedServerKey === key;
                          return (
                            <button
                              key={`${srv.name}-${idx}`}
                              type="button"
                              role="menuitemradio"
                              aria-checked={isSelected}
                              className="source-option"
                              onClick={() => selectServer(key)}
                            >
                              <span>{srv.name}</span>
                              {isSelected ? <Check size={14} /> : null}
                            </button>
                          );
                        })
                      ) : (
                        <div className="source-popover-empty">No primary sources</div>
                      )}
                    </div>

                    {resolvedPlayer && resolvedPlayer.backups.length > 0 ? (
                      <div className="source-popover-section">
                        <div className="source-popover-label">Backups</div>
                        {resolvedPlayer.backups.map((srv, idx) => {
                          const key = `backup:${idx}`;
                          const isSelected = selectedServerKey === key;
                          return (
                            <button
                              key={`${srv.name}-${idx}`}
                              type="button"
                              role="menuitemradio"
                              aria-checked={isSelected}
                              className="source-option"
                              onClick={() => selectServer(key)}
                            >
                              <span>{srv.name}</span>
                              {isSelected ? <Check size={14} /> : null}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}

                    <div className="source-popover-footer">
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={effectiveSandbox}
                        className={`source-shield-row${effectiveSandbox ? ' on' : ' off'}`}
                        onClick={togglePopupShield}
                      >
                        <span className="source-shield-label">
                          {effectiveSandbox ? <ShieldCheck size={14} /> : <ShieldOff size={14} />}
                          Popup Shield
                        </span>
                        <span className="source-shield-state">{effectiveSandbox ? 'ON' : 'OFF'}</span>
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            <button
              type="button"
              className="icon-btn"
              onClick={() => setLightsOut((v) => !v)}
              aria-pressed={lightsOut}
              aria-label={lightsOut ? 'Turn theater lights up' : 'Dim theater lights'}
              title={lightsOut ? 'Lights up' : 'Theater lights out'}
            >
              <Moon size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => onToggleSave(movie)}
              aria-pressed={saved}
              aria-label={saved ? 'Remove from watchlist' : 'Add to watchlist'}
              title={saved ? 'Saved in watchlist' : 'Add to watchlist'}
            >
              <Bookmark size={16} fill={saved ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              aria-label="Close theater (Escape)"
              title="Close (Esc)"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="player-stage">
          {isTmdb ? (
            playerLoading ? (
              <div className="player-placeholder">
                <Loader2 size={28} className="spin" />
                <div>Starting playback...</div>
              </div>
            ) : playerError ? (
              <div className="player-placeholder">
                <AlertCircle size={28} />
                <div>{playerError}</div>
              </div>
            ) : activeServer ? (
              <iframe
                key={`${activeServer.url}:${effectiveSandbox ? 'shielded' : 'open'}`}
                src={activeServer.url}
                title={`${activeMovie.title} — ${activeServer.name}`}
                width="100%"
                height="100%"
                frameBorder="0"
                allowFullScreen
                allow="encrypted-media; autoplay *; fullscreen *"
                referrerPolicy={activeServer.referrer || 'no-referrer'}
                sandbox={effectiveSandbox ? IFRAME_SANDBOX : undefined}
                className="player-iframe"
              />
            ) : (
              <div className="player-placeholder">
                <Server size={28} />
                <div>No playback source available.</div>
              </div>
            )
          ) : loading ? (
            <div className="player-placeholder">
              <Loader2 size={28} className="spin" />
              <div>Loading stream...</div>
            </div>
          ) : error ? (
            <div className="player-placeholder">
              <AlertCircle size={28} />
              <div>{error}</div>
              {activeMovie.externalUrl ? (
                <a
                  href={activeMovie.externalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-secondary"
                >
                  Open source page
                  <ExternalLink size={15} />
                </a>
              ) : null}
            </div>
          ) : activeStream && !streamError ? (
            <video
              key={activeStream.url}
              ref={videoRef}
              className="player-video"
              src={activeStream.url}
              poster={activeMovie.backdropUrl || activeMovie.posterUrl || undefined}
              controls
              autoPlay
              playsInline
              preload="metadata"
              onLoadedMetadata={handleVideoLoadedMetadata}
              onTimeUpdate={handleVideoTimeUpdate}
              onPause={handleVideoTimeUpdate}
              onError={handleVideoError}
            >
              {(detail?.subtitles || []).map((track, idx) => (
                <track
                  key={track.url}
                  kind="subtitles"
                  src={track.url}
                  srcLang={track.lang}
                  label={track.label}
                  default={idx === 0}
                />
              ))}
            </video>
          ) : youtubeKey ? (
            <iframe
              className="player-iframe"
              src={`https://www.youtube.com/embed/${encodeURIComponent(youtubeKey)}?autoplay=1&rel=0`}
              title={`${activeMovie.title} trailer`}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
              allowFullScreen
            />
          ) : (
            <div className="player-placeholder">
              <Film size={28} />
              <div>
                {streamError ||
                  (movie.source === 'imdb'
                    ? 'Copyrighted theatrical release — open IMDb or legal streaming platforms to watch.'
                    : 'No browser-playable stream was found for this title.')}
              </div>
              {activeMovie.externalUrl ? (
                <a
                  href={activeMovie.externalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-primary"
                >
                  Open official page
                  <ExternalLink size={15} />
                </a>
              ) : null}
            </div>
          )}
        </div>

        {resumedFrom !== null ? (
          <div className="resume-banner">
            <span className="tabular">Resumed where you left off ({formatClock(resumedFrom)})</span>
            <button type="button" className="mini-btn" onClick={restartFromBeginning}>
              Start from 0:00
            </button>
          </div>
        ) : null}

        {!isTmdb && activeStream && !loading && !error ? (
          <div className="player-controls-bar">
            <div className="controls-group">
              <button type="button" className="mini-btn" onClick={() => seekBy(-15)} title="Back 15 seconds (Left arrow)">
                <RotateCcw size={13} />
                -15s
              </button>
              <button type="button" className="mini-btn" onClick={() => seekBy(15)} title="Forward 15 seconds (Right arrow)">
                <RotateCw size={13} />
                +15s
              </button>
              <button type="button" className="mini-btn" onClick={requestFullscreen} title="Fullscreen (F)">
                <Maximize2 size={13} />
                Fullscreen
              </button>
              <select
                aria-label="Playback speed"
                className="sort-select tabular"
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
              >
                {SPEEDS.map((s) => (
                  <option key={s} value={s}>
                    {s}x speed
                  </option>
                ))}
              </select>
            </div>

            <div className="controls-group">
              {streams.length > 1
                ? streams.map((stream, idx) => (
                    <button
                      key={stream.url}
                      type="button"
                      className="mini-btn"
                      aria-pressed={idx === streamIndex}
                      onClick={() => {
                        setStreamIndex(idx);
                        setStreamError(null);
                      }}
                    >
                      {stream.label}
                    </button>
                  ))
                : null}
              <span className="shortcut-hint">Space play · ←/→ 15s · F full · M mute</span>
            </div>
          </div>
        ) : null}

        {isTmdb && mediaType === 'tv' ? (
          <div className="tv-episode-bar">
            <div className="imdb-tv-controls">
              <label className="tv-num-field">
                <span>Season</span>
                {detail?.seasons && detail.seasons.length > 0 ? (
                  <select
                    aria-label="Select season"
                    className="sort-select tabular"
                    value={season}
                    onChange={(e) => {
                      setSeason(Math.max(1, Number(e.target.value) || 1));
                      setEpisode(1);
                    }}
                  >
                    {detail.seasons.map((s) => (
                      <option key={s.seasonNumber} value={s.seasonNumber}>
                        Season {s.seasonNumber}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="number"
                    min={1}
                    max={totalSeasons}
                    value={season}
                    onChange={(e) => {
                      setSeason(Math.max(1, Math.floor(Number(e.target.value)) || 1));
                      setEpisode(1);
                    }}
                    className="sort-select tabular tv-num-input"
                  />
                )}
              </label>

              <label className="tv-num-field">
                <span>Episode</span>
                <input
                  type="number"
                  min={1}
                  max={maxEpisodes}
                  value={episode}
                  onChange={(e) => setEpisode(Math.max(1, Math.floor(Number(e.target.value)) || 1))}
                  className="sort-select tabular tv-num-input"
                />
              </label>
              {currentSeasonMeta ? (
                <span className="shortcut-hint tabular">of {currentSeasonMeta.episodeCount}</span>
              ) : null}
            </div>

            <div className="controls-group">
              <button
                type="button"
                className="mini-btn"
                disabled={episode <= 1}
                onClick={() => setEpisode((ep) => Math.max(1, ep - 1))}
                title="Previous episode"
              >
                <ChevronLeft size={14} />
                Prev
              </button>
              <button
                type="button"
                className="mini-btn"
                disabled={episode >= maxEpisodes}
                onClick={() => setEpisode((ep) => Math.min(maxEpisodes, ep + 1))}
                title="Next episode"
              >
                Next
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        ) : null}

        <div className="theater-body">
          <div className="theater-poster">
            <PosterImage src={activeMovie.posterUrl} title={activeMovie.title} year={activeMovie.year} />
          </div>

          <div className="theater-info">
            <div className="chip-row">
              {activeMovie.year ? <span className="meta-chip tabular">{activeMovie.year}</span> : null}
              {detail?.contentRating ? <span className="meta-chip">{detail.contentRating}</span> : null}
              {activeMovie.runtimeMinutes ? (
                <span className="meta-chip tabular">{formatDuration(activeMovie.runtimeMinutes)}</span>
              ) : null}
              {detail?.numberOfSeasons ? (
                <span className="meta-chip tabular">
                  {detail.numberOfSeasons} {detail.numberOfSeasons === 1 ? 'Season' : 'Seasons'}
                </span>
              ) : null}
              {activeMovie.rating ? (
                <span className="meta-chip rating-inline tabular">
                  <Star size={12} fill="currentColor" />
                  {activeMovie.rating.toFixed(1)}
                </span>
              ) : null}
              {activeMovie.genres.map((g) => (
                <span key={g} className="meta-chip">
                  {g}
                </span>
              ))}
            </div>

            <p className="detail-summary">{activeMovie.summary}</p>

            <div className="detail-facts">
              <div>
                <div className="fact-label">{mediaType === 'tv' ? 'Creator' : 'Director'}</div>
                <div className="fact-value">{activeMovie.director}</div>
              </div>
              {detail?.cast && detail.cast.length > 0 ? (
                <div>
                  <div className="fact-label">Cast</div>
                  <div className="fact-value">{detail.cast.join(', ')}</div>
                </div>
              ) : null}
              {activeStream && activeStream.sizeBytes > 0 ? (
                <div>
                  <div className="fact-label">Stream File</div>
                  <div className="fact-value tabular">
                    {activeStream.label} · {Math.round(activeStream.sizeBytes / (1024 * 1024))} MB
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {detail && detail.related.length > 0 ? (
          <div className="related-block">
            <div className="section-header">
              <h3 className="section-title">More Like This</h3>
            </div>
            <div className="related-grid">
              {detail.related.map((item) => (
                <button
                  key={`${item.source}:${item.mediaType || 'movie'}:${item.id}`}
                  type="button"
                  className="movie-card"
                  style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left' }}
                  onClick={() => onSelectRelated(item)}
                >
                  <div className="poster-frame">
                    <PosterImage src={item.posterUrl} title={item.title} year={item.year} />
                  </div>
                  <div className="card-title-row">
                    <span className="card-title">{item.title}</span>
                    {item.year ? <span className="card-year tabular">{item.year}</span> : null}
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
