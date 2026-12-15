import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Film,
  Loader2,
  Moon,
  Play,
  RotateCcw,
  Star,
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
import { formatClock } from '../captions';
import { NetflixIframeFrame } from './NetflixIframeFrame';
import { NetflixPlayer } from './NetflixPlayer';
import { movieKey } from '../storage';
import { PosterImage } from './PosterImage';

interface TheaterModalProps {
  movie: MovieSummary;
  saved: boolean;
  savedProgress?: WatchProgress;
  onClose: () => void;
  onToggleSave: (movie: MovieSummary) => void;
  onProgressUpdate: (movie: MovieSummary, currentTime: number, duration: number) => void;
  onRecordOpen: (movie: MovieSummary, options?: { season?: number; episode?: number }) => void;
  onSelectRelated: (movie: MovieSummary) => void;
}

const RESUME_MIN_SECONDS = 10;

function formatDuration(minutes: number | null): string {
  if (!minutes || minutes <= 0) return 'Feature length';
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
}

export function TheaterModal({
  movie,
  saved,
  savedProgress,
  onClose,
  onToggleSave,
  onProgressUpdate,
  onRecordOpen,
  onSelectRelated
}: TheaterModalProps) {
  const isTmdb = movie.source === 'tmdb';
  const mediaType = movie.mediaType === 'tv' ? 'tv' : 'movie';

  const [detail, setDetail] = useState<MovieDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [lightsOut, setLightsOut] = useState(false);
  const [playerOpen, setPlayerOpen] = useState(true);
  const [playerStartAt, setPlayerStartAt] = useState(0);

  const [season, setSeason] = useState(() => (isTmdb && mediaType === 'tv' ? savedProgress?.season || 1 : 1));
  const [episode, setEpisode] = useState(() => (isTmdb && mediaType === 'tv' ? savedProgress?.episode || 1 : 1));
  const [shieldOverrides, setShieldOverrides] = useState<Record<string, boolean>>({});
  const [resolvedPlayer, setResolvedPlayer] = useState<PlayerResolveResponse | null>(null);
  const [playerLoading, setPlayerLoading] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [selectedServerKey, setSelectedServerKey] = useState<string>('primary:0');

  const savedProgressRef = useRef(savedProgress);
  savedProgressRef.current = savedProgress;
  const movieRef = useRef(movie);
  movieRef.current = movie;
  const onRecordOpenRef = useRef(onRecordOpen);
  onRecordOpenRef.current = onRecordOpen;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setDetail(null);
    setPlayerOpen(true);
    const resumeAt = savedProgressRef.current?.currentTime || 0;
    setPlayerStartAt(resumeAt >= RESUME_MIN_SECONDS ? resumeAt : 0);
    setSeason(movie.source === 'tmdb' && mediaType === 'tv' ? savedProgressRef.current?.season || 1 : 1);
    setEpisode(movie.source === 'tmdb' && mediaType === 'tv' ? savedProgressRef.current?.episode || 1 : 1);
    setShieldOverrides({});
    setSelectedServerKey('primary:0');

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
    if (!isTmdb) return;
    onRecordOpenRef.current(movieRef.current, mediaType === 'tv' ? { season, episode } : undefined);
  }, [isTmdb, movie.id, mediaType, season, episode]);

  const activeMovie = detail || movie;
  const streams = detail?.streams || [];
  const activeStream = streams[0] || null;
  const youtubeKey = detail?.youtubeKey || null;
  const hasNativeStream = !isTmdb && !loading && !error && streams.length > 0;
  const nativePlayerVisible = hasNativeStream && playerOpen;

  useEffect(() => {
    if (nativePlayerVisible || isTmdb) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isTmdb, nativePlayerVisible, onClose]);

  const allServers = useMemo(() => {
    if (!resolvedPlayer) return [] as Array<{ key: string; entry: ResolvedServerEntry }>;
    return [
      ...resolvedPlayer.servers.map((entry, idx) => ({ key: `primary:${idx}`, entry })),
      ...resolvedPlayer.backups.map((entry, idx) => ({ key: `backup:${idx}`, entry }))
    ];
  }, [resolvedPlayer]);

  const activeServerIndex = useMemo(() => {
    if (allServers.length === 0) return 0;
    const idx = allServers.findIndex((item) => item.key === selectedServerKey);
    return idx >= 0 ? idx : 0;
  }, [allServers, selectedServerKey]);

  const activeServer: ResolvedServerEntry | null = allServers[activeServerIndex]?.entry || null;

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

  const openPlayer = (startAt: number) => {
    setPlayerStartAt(startAt);
    setPlayerOpen(true);
  };

  useEffect(() => {
    if (playerOpen) return;
    const resumeAt = savedProgress?.currentTime || 0;
    setPlayerStartAt(resumeAt >= RESUME_MIN_SECONDS ? resumeAt : 0);
  }, [playerOpen, savedProgress]);

  const handlePlayerProgress = (currentTime: number, duration: number) => {
    onProgressUpdate(movie, currentTime, duration);
  };

  const togglePopupShield = () => {
    setShieldOverrides((prev) => ({
      ...prev,
      [selectedServerKey]: !effectiveSandbox
    }));
  };

  const cycleSource = () => {
    if (allServers.length < 2) return;
    const next = allServers[(activeServerIndex + 1) % allServers.length];
    setSelectedServerKey(next.key);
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
      <div className={`theater-modal${isTmdb ? ' tmdb-watch' : ''}`}>
        {isTmdb ? (
          <NetflixIframeFrame
            title={activeMovie.title}
            episodeLabel={
              mediaType === 'tv' ? `S${season}:E${episode}` : activeMovie.year ? String(activeMovie.year) : null
            }
            saved={saved}
            lightsOut={lightsOut}
            loading={playerLoading}
            error={playerError}
            activeServer={activeServer}
            serverCount={allServers.length}
            activeServerIndex={activeServerIndex}
            effectiveSandbox={effectiveSandbox}
            onClose={onClose}
            onCycleSource={cycleSource}
            onTogglePopupShield={togglePopupShield}
            onToggleSave={() => onToggleSave(movie)}
            onToggleLightsOut={() => setLightsOut((v) => !v)}
          />
        ) : (
          <>
            <div className="theater-header">
              <div className="theater-header-left">
                <span className={`hero-badge${activeMovie.playbackType === 'full_movie' ? '' : ' trailer'}`}>
                  {activeMovie.playbackType === 'full_movie'
                    ? 'Full Movie'
                    : activeMovie.playbackType === 'trailer'
                      ? 'Trailer'
                      : 'Details'}
                </span>
                <h2 className="theater-header-title" title={activeMovie.title}>
                  {activeMovie.title}
                </h2>
              </div>

              <div className="theater-header-actions">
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
              {loading ? (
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
              ) : activeStream ? (
                <div className="player-launch">
                  <PosterImage
                    src={activeMovie.backdropUrl || activeMovie.posterUrl}
                    title={activeMovie.title}
                    year={activeMovie.year}
                    className="player-launch-art"
                  />
                  <div className="player-launch-actions">
                    {playerStartAt >= RESUME_MIN_SECONDS ? (
                      <>
                        <button type="button" className="btn btn-primary" onClick={() => openPlayer(playerStartAt)}>
                          <Play size={18} fill="currentColor" />
                          Resume from {formatClock(playerStartAt)}
                        </button>
                        <button type="button" className="btn btn-secondary" onClick={() => openPlayer(0)}>
                          <RotateCcw size={16} />
                          Start over
                        </button>
                      </>
                    ) : (
                      <button type="button" className="btn btn-primary" onClick={() => openPlayer(0)}>
                        <Play size={18} fill="currentColor" />
                        Play
                      </button>
                    )}
                  </div>
                </div>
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
                    {movie.source === 'imdb'
                      ? 'Copyrighted theatrical release — open IMDb or legal streaming platforms to watch.'
                      : 'No browser-playable stream was found for this title.'}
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
          </>
        )}

        {nativePlayerVisible ? (
          <NetflixPlayer
            key={`${movie.source}:${movie.id}:${playerStartAt}`}
            contentKey={movieKey(movie)}
            title={activeMovie.title}
            episodeLabel={activeMovie.year ? String(activeMovie.year) : null}
            streams={streams}
            subtitles={detail?.subtitles || []}
            poster={activeMovie.backdropUrl || activeMovie.posterUrl}
            startAt={playerStartAt}
            onProgress={handlePlayerProgress}
            onClose={() => setPlayerOpen(false)}
          />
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
