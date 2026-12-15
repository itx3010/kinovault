import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import type { ServerOptionItem } from './NetflixIframeFrame';
import { NetflixPlayer } from './NetflixPlayer';
import { loadPopupShield, movieKey, savePopupShield } from '../storage';
import { PosterImage } from './PosterImage';

interface TheaterModalProps {
  movie: MovieSummary;
  saved: boolean;
  savedProgress?: WatchProgress;
  focusDetails?: boolean;
  onClose: () => void;
  onToggleSave: (movie: MovieSummary) => void;
  onProgressUpdate: (movie: MovieSummary, currentTime: number, duration: number) => void;
  onRecordOpen: (movie: MovieSummary, options?: { season?: number; episode?: number }) => void;
  onSelectRelated: (movie: MovieSummary) => void;
}

const RESUME_MIN_SECONDS = 10;
const MAX_EPISODE_PILLS = 120;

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
  focusDetails = false,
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
  const [popupShield, setPopupShield] = useState<boolean>(() => loadPopupShield());
  const [resolvedPlayer, setResolvedPlayer] = useState<PlayerResolveResponse | null>(null);
  const [playerLoading, setPlayerLoading] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [playerRetryTick, setPlayerRetryTick] = useState(0);
  const [selectedServerKey, setSelectedServerKey] = useState<string>('primary:0');

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const detailsRef = useRef<HTMLDivElement | null>(null);
  const relatedRef = useRef<HTMLDivElement | null>(null);
  const [relatedCanPrev, setRelatedCanPrev] = useState(false);
  const [relatedCanNext, setRelatedCanNext] = useState(false);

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
    setSelectedServerKey('primary:0');

    if (backdropRef.current && !focusDetails) {
      backdropRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }

    const loader =
      movie.source === 'tmdb'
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
  }, [movie.id, movie.source, mediaType, focusDetails]);

  useEffect(() => {
    if (!focusDetails) return;
    const timer = window.setTimeout(() => {
      detailsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [focusDetails, movie.id]);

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
  }, [isTmdb, mediaType, movie.id, movie.title, season, episode, playerRetryTick]);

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

  const primaryServers = useMemo<ServerOptionItem[]>(() => {
    if (!resolvedPlayer) return [];
    return resolvedPlayer.servers.map((entry, idx) => ({ key: `primary:${idx}`, entry }));
  }, [resolvedPlayer]);

  const backupServers = useMemo<ServerOptionItem[]>(() => {
    if (!resolvedPlayer) return [];
    return resolvedPlayer.backups.map((entry, idx) => ({ key: `backup:${idx}`, entry }));
  }, [resolvedPlayer]);

  const allServers = useMemo<ServerOptionItem[]>(
    () => [...primaryServers, ...backupServers],
    [primaryServers, backupServers]
  );

  const activeServerIndex = useMemo(() => {
    if (allServers.length === 0) return 0;
    const idx = allServers.findIndex((item) => item.key === selectedServerKey);
    return idx >= 0 ? idx : 0;
  }, [allServers, selectedServerKey]);

  const activeServerKey = allServers[activeServerIndex]?.key || 'primary:0';
  const activeServer: ResolvedServerEntry | null = allServers[activeServerIndex]?.entry || null;
  const effectiveSandbox = popupShield;

  const currentSeasonMeta = useMemo(() => {
    if (!detail?.seasons?.length) return null;
    return detail.seasons.find((s) => s.seasonNumber === season) || null;
  }, [detail?.seasons, season]);

  const totalSeasons = detail?.numberOfSeasons || detail?.seasons?.length || 99;
  const knownEpisodeCount = currentSeasonMeta?.episodeCount || 0;
  const maxEpisodes = knownEpisodeCount || 999;

  const updateRelatedScroll = useCallback(() => {
    const el = relatedRef.current;
    if (!el) return;
    setRelatedCanPrev(el.scrollLeft > 10);
    setRelatedCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 10);
  }, []);

  useEffect(() => {
    updateRelatedScroll();
    const el = relatedRef.current;
    if (typeof ResizeObserver !== 'undefined' && el) {
      const ro = new ResizeObserver(updateRelatedScroll);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateRelatedScroll);
    return () => window.removeEventListener('resize', updateRelatedScroll);
  }, [detail?.related.length, updateRelatedScroll]);

  const scrollRelated = (direction: -1 | 1) => {
    const el = relatedRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * Math.max(240, Math.round(el.clientWidth * 0.8)), behavior: 'smooth' });
  };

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
    setPopupShield((prev) => {
      const next = !prev;
      savePopupShield(next);
      return next;
    });
  };

  const cycleSource = () => {
    if (allServers.length < 2) return;
    const next = allServers[(activeServerIndex + 1) % allServers.length];
    setSelectedServerKey(next.key);
  };

  const handleSeasonSelect = (nextSeason: number) => {
    const safe = Math.max(1, Math.floor(nextSeason) || 1);
    if (safe === season) return;
    setSeason(safe);
    setEpisode(1);
  };

  const backdropArt = activeMovie.backdropUrl || activeMovie.posterUrl;
  const showSeasonPills = Boolean(detail?.seasons && detail.seasons.length > 0 && detail.seasons.length <= 8);
  const showEpisodePills = knownEpisodeCount > 0 && knownEpisodeCount <= MAX_EPISODE_PILLS;

  return (
    <div
      ref={backdropRef}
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
            primaryServers={primaryServers}
            backupServers={backupServers}
            selectedServerKey={activeServerKey}
            serverCount={allServers.length}
            activeServerIndex={activeServerIndex}
            effectiveSandbox={effectiveSandbox}
            onClose={onClose}
            onSelectServer={setSelectedServerKey}
            onCycleSource={cycleSource}
            onRetryPlayer={() => setPlayerRetryTick((v) => v + 1)}
            onTogglePopupShield={togglePopupShield}
            onToggleSave={() => onToggleSave(movie)}
            onToggleLightsOut={() => setLightsOut((v) => !v)}
          />
        ) : (
          <>
            <div className="theater-header">
              <div className="theater-header-left">
                <span className="hero-badge trailer">
                  {activeMovie.playbackType === 'trailer' ? 'Trailer' : 'Details'}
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
                  aria-label={saved ? 'Remove from My List' : 'Add to My List'}
                  title={saved ? 'Saved in My List' : 'Add to My List'}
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
                <div className="player-placeholder" role="alert">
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
          <div className="tv-picker-panel" aria-label="Season and episode picker">
            <div className="tv-picker-top">
              <div className="tv-season-area">
                <span className="tv-picker-heading">
                  Episodes
                  <span className="tv-picker-current tabular">
                    S{season}:E{episode}
                  </span>
                </span>

                {showSeasonPills && detail?.seasons ? (
                  <div className="season-pills" role="group" aria-label="Seasons">
                    {detail.seasons.map((s) => (
                      <button
                        key={s.seasonNumber}
                        type="button"
                        className={`season-pill tabular${season === s.seasonNumber ? ' active' : ''}`}
                        aria-pressed={season === s.seasonNumber}
                        onClick={() => handleSeasonSelect(s.seasonNumber)}
                      >
                        S{s.seasonNumber}
                      </button>
                    ))}
                  </div>
                ) : detail?.seasons && detail.seasons.length > 0 ? (
                  <select
                    aria-label="Select season"
                    className="sort-select tabular"
                    value={season}
                    onChange={(e) => handleSeasonSelect(Number(e.target.value))}
                  >
                    {detail.seasons.map((s) => (
                      <option key={s.seasonNumber} value={s.seasonNumber}>
                        Season {s.seasonNumber} ({s.episodeCount} ep)
                      </option>
                    ))}
                  </select>
                ) : (
                  <label className="tv-num-field">
                    <span>Season</span>
                    <input
                      type="number"
                      min={1}
                      max={totalSeasons}
                      value={season}
                      onChange={(e) => handleSeasonSelect(Number(e.target.value))}
                      className="sort-select tabular tv-num-input"
                    />
                  </label>
                )}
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

            {showEpisodePills ? (
              <div className="episode-pill-grid" role="group" aria-label={`Season ${season} episodes`}>
                {Array.from({ length: knownEpisodeCount }, (_, idx) => {
                  const epNum = idx + 1;
                  const selected = episode === epNum;
                  return (
                    <button
                      key={epNum}
                      type="button"
                      className={`episode-pill tabular${selected ? ' active' : ''}`}
                      aria-pressed={selected}
                      aria-label={`Season ${season} Episode ${epNum}`}
                      onClick={() => setEpisode(epNum)}
                    >
                      E{epNum}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="imdb-tv-controls">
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
            )}
          </div>
        ) : null}

        <div ref={detailsRef} className="theater-details-wrap">
          {backdropArt ? (
            <div className="theater-details-backdrop" aria-hidden="true">
              <img src={backdropArt} alt="" className="theater-details-backdrop-img" />
              <div className="theater-details-backdrop-scrim" />
            </div>
          ) : null}

          <div className="theater-body">
            <div className="theater-poster">
              <PosterImage src={activeMovie.posterUrl} title={activeMovie.title} year={activeMovie.year} />
            </div>

            <div className="theater-info">
              <div className="theater-title-row">
                <h2 className="theater-detail-title">{activeMovie.title}</h2>
              </div>

              <div className="chip-row">
                {activeMovie.rating ? (
                  <span className="meta-chip rating-inline tabular">
                    <Star size={12} fill="currentColor" />
                    {activeMovie.rating.toFixed(1)}
                  </span>
                ) : null}
                {activeMovie.year ? <span className="meta-chip tabular">{activeMovie.year}</span> : null}
                {detail?.contentRating ? <span className="meta-chip rating-cert">{detail.contentRating}</span> : null}
                {activeMovie.runtimeMinutes ? (
                  <span className="meta-chip tabular">{formatDuration(activeMovie.runtimeMinutes)}</span>
                ) : null}
                {detail?.numberOfSeasons ? (
                  <span className="meta-chip tabular">
                    {detail.numberOfSeasons} {detail.numberOfSeasons === 1 ? 'Season' : 'Seasons'}
                  </span>
                ) : null}
                {activeMovie.genres.map((g) => (
                  <span key={g} className="meta-chip genre">
                    {g}
                  </span>
                ))}
              </div>

              <p className="detail-summary">{activeMovie.summary}</p>

              {loading ? (
                <div className="detail-skeleton-group" aria-busy="true" aria-label="Loading title details">
                  <div className="detail-skel-line short" />
                  <div className="detail-skel-chips">
                    <span className="detail-skel-chip" />
                    <span className="detail-skel-chip" />
                    <span className="detail-skel-chip" />
                    <span className="detail-skel-chip" />
                  </div>
                </div>
              ) : (
                <div className="detail-facts">
                  {activeMovie.director ? (
                    <div>
                      <div className="fact-label">{mediaType === 'tv' ? 'Creator' : 'Director'}</div>
                      <div className="fact-value">{activeMovie.director}</div>
                    </div>
                  ) : null}

                  {detail?.cast && detail.cast.length > 0 ? (
                    <div className="fact-cast-block">
                      <div className="fact-label">Cast</div>
                      <div className="cast-list">
                        {detail.cast.slice(0, 12).map((member) => (
                          <span key={member} className="cast-chip">
                            {member}
                          </span>
                        ))}
                      </div>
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
              )}
            </div>
          </div>

          {detail && detail.related.length > 0 ? (
            <div className="related-block">
              <div className="section-header">
                <h3 className="section-title">More Like This</h3>
                <div className="related-arrows">
                  <button
                    type="button"
                    className="related-arrow-btn"
                    disabled={!relatedCanPrev}
                    aria-label="Scroll similar titles left"
                    title="Scroll left"
                    onClick={() => scrollRelated(-1)}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    type="button"
                    className="related-arrow-btn"
                    disabled={!relatedCanNext}
                    aria-label="Scroll similar titles right"
                    title="Scroll right"
                    onClick={() => scrollRelated(1)}
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>

              <div ref={relatedRef} className="related-track" onScroll={updateRelatedScroll}>
                {detail.related.map((item) => (
                  <button
                    key={`${item.source}:${item.mediaType || 'movie'}:${item.id}`}
                    type="button"
                    className="related-card"
                    aria-label={`Open ${item.title}${item.year ? ` (${item.year})` : ''}`}
                    onClick={() => onSelectRelated(item)}
                  >
                    <div className="related-poster-frame">
                      <PosterImage src={item.posterUrl} title={item.title} year={item.year} />
                      {item.rating ? (
                        <span className="related-rating-chip tabular">
                          <Star size={10} fill="currentColor" />
                          {item.rating.toFixed(1)}
                        </span>
                      ) : null}
                      <span className="related-play-overlay" aria-hidden="true">
                        <span className="related-play-circle">
                          <Play size={14} fill="currentColor" />
                        </span>
                      </span>
                    </div>
                    <div className="related-meta">
                      <span className="related-title" title={item.title}>
                        {item.title}
                      </span>
                      {item.year ? <span className="card-year tabular">{item.year}</span> : null}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
