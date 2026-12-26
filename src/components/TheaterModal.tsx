import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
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
  fetchTmdbSeason,
  resolvePlayerUrls
} from '../api';
import type {
  MovieDetail,
  MovieSummary,
  PlayerResolveResponse,
  ResolvedServerEntry,
  SeasonDetail,
  WatchProgress
} from '../types';
import { formatClock } from '../captions';
import { NetflixIframeFrame } from './NetflixIframeFrame';
import type { ServerOptionItem } from './NetflixIframeFrame';
import {
  downloadItemKey,
  loadPopupShield,
  loadPreferredServer,
  loadSavedServerForTitle,
  movieKey,
  savePopupShield,
  saveServerForTitle
} from '../storage';
import { PosterImage } from './PosterImage';

const LazyNetflixPlayer = lazy(() => import('./NetflixPlayer'));

interface TheaterModalProps {
  movie: MovieSummary;
  saved: boolean;
  savedProgress?: WatchProgress;
  focusDetails?: boolean;
  downloadKeys?: Set<string>;
  onQueueDownload?: (input: {
    movie: MovieSummary;
    season?: number;
    episode?: number;
    episodeName?: string | null;
    streamUrl?: string | null;
  }) => void;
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

function findServerKeyByName(servers: ServerOptionItem[], targetName: string | null): string | null {
  if (!targetName) return null;
  const lower = targetName.trim().toLowerCase();
  if (!lower) return null;
  const match = servers.find((item) => item.entry.name.trim().toLowerCase() === lower);
  return match ? match.key : null;
}

export function TheaterModal({
  movie,
  saved,
  savedProgress,
  focusDetails = false,
  downloadKeys,
  onQueueDownload,
  onClose,
  onToggleSave,
  onProgressUpdate,
  onRecordOpen,
  onSelectRelated
}: TheaterModalProps) {
  const isTmdb = movie.source === 'tmdb';
  const mediaType = movie.mediaType === 'tv' ? 'tv' : 'movie';
  const titleKey = movieKey(movie);

  const [detail, setDetail] = useState<MovieDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [lightsOut, setLightsOut] = useState(false);
  const [playerOpen, setPlayerOpen] = useState(true);
  const [playerStartAt, setPlayerStartAt] = useState(0);
  const [trailerMode, setTrailerMode] = useState(false);

  const [season, setSeason] = useState(() => (isTmdb && mediaType === 'tv' ? savedProgress?.season || 1 : 1));
  const [episode, setEpisode] = useState(() => (isTmdb && mediaType === 'tv' ? savedProgress?.episode || 1 : 1));
  const [seasonDetail, setSeasonDetail] = useState<SeasonDetail | null>(null);
  const [seasonLoading, setSeasonLoading] = useState(false);
  const [seasonError, setSeasonError] = useState<string | null>(null);

  const [popupShield, setPopupShield] = useState<boolean>(() => loadPopupShield());
  const [resolvedPlayer, setResolvedPlayer] = useState<PlayerResolveResponse | null>(null);
  const [playerLoading, setPlayerLoading] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [playerRetryTick, setPlayerRetryTick] = useState(0);
  const [selectedServerKey, setSelectedServerKey] = useState<string>('primary:0');

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const detailsRef = useRef<HTMLDivElement | null>(null);
  const relatedRef = useRef<HTMLDivElement | null>(null);
  const serverInitializedForRef = useRef<string | null>(null);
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
    setTrailerMode(false);
    setSeasonDetail(null);
    setSeasonError(null);
    const resumeAt = savedProgressRef.current?.currentTime || 0;
    setPlayerStartAt(resumeAt >= RESUME_MIN_SECONDS ? resumeAt : 0);
    setSeason(movie.source === 'tmdb' && mediaType === 'tv' ? savedProgressRef.current?.season || 1 : 1);
    setEpisode(movie.source === 'tmdb' && mediaType === 'tv' ? savedProgressRef.current?.episode || 1 : 1);
    setSelectedServerKey('primary:0');
    serverInitializedForRef.current = null;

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
    if (!isTmdb || mediaType !== 'tv') {
      setSeasonDetail(null);
      setSeasonLoading(false);
      setSeasonError(null);
      return;
    }

    const controller = new AbortController();
    setSeasonLoading(true);
    setSeasonError(null);

    fetchTmdbSeason(movie.id, season, controller.signal)
      .then((data) => {
        setSeasonDetail(data);
        setSeasonLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setSeasonDetail(null);
        setSeasonError(err instanceof Error ? err.message : 'Unable to load episode guide.');
        setSeasonLoading(false);
      });

    return () => controller.abort();
  }, [isTmdb, mediaType, movie.id, season]);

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

  useEffect(() => {
    if (allServers.length === 0) return;
    if (serverInitializedForRef.current === titleKey) return;
    serverInitializedForRef.current = titleKey;

    const savedForTitle = loadSavedServerForTitle(titleKey);
    const preferredGlobal = loadPreferredServer();
    const matchedKey =
      findServerKeyByName(allServers, savedForTitle) ||
      findServerKeyByName(allServers, preferredGlobal) ||
      allServers[0].key;
    setSelectedServerKey(matchedKey);
  }, [allServers, titleKey]);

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

  const seasonEpisodes = seasonDetail?.seasonNumber === season ? seasonDetail.episodes : [];
  const totalSeasons = detail?.numberOfSeasons || detail?.seasons?.length || 99;
  const knownEpisodeCount = seasonEpisodes.length || currentSeasonMeta?.episodeCount || 0;
  const maxEpisodes = knownEpisodeCount || 999;

  const nextEpisodeTarget = useMemo(() => {
    if (mediaType !== 'tv') return null;
    if (knownEpisodeCount > 0) {
      if (episode < knownEpisodeCount) {
        return { season, episode: episode + 1 };
      }
      const nextSeason = detail?.seasons
        ?.filter((s) => s.seasonNumber > season)
        .sort((a, b) => a.seasonNumber - b.seasonNumber)[0];
      if (nextSeason) {
        return { season: nextSeason.seasonNumber, episode: 1 };
      }
      return null;
    }
    if (episode < maxEpisodes) {
      return { season, episode: episode + 1 };
    }
    return null;
  }, [mediaType, knownEpisodeCount, episode, season, detail?.seasons, maxEpisodes]);

  const nextEpisodeLabel = nextEpisodeTarget
    ? `S${nextEpisodeTarget.season}:E${nextEpisodeTarget.episode}`
    : null;

  const handleNextEpisode = useCallback(() => {
    if (!nextEpisodeTarget) return;
    setSeason(nextEpisodeTarget.season);
    setEpisode(nextEpisodeTarget.episode);
    setTrailerMode(false);
  }, [nextEpisodeTarget]);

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

  const handleSelectServer = useCallback(
    (key: string) => {
      setSelectedServerKey(key);
      const found = allServers.find((item) => item.key === key);
      if (found) {
        saveServerForTitle(titleKey, found.entry.name);
      }
    },
    [allServers, titleKey]
  );

  const cycleSource = useCallback(() => {
    if (allServers.length < 2) return;
    const next = allServers[(activeServerIndex + 1) % allServers.length];
    setSelectedServerKey(next.key);
    saveServerForTitle(titleKey, next.entry.name);
  }, [allServers, activeServerIndex, titleKey]);

  const handleSeasonSelect = (nextSeason: number) => {
    const safe = Math.max(1, Math.floor(nextSeason) || 1);
    if (safe === season) return;
    setSeason(safe);
    setEpisode(1);
    setTrailerMode(false);
  };

  const handleEpisodeSelect = (nextEpisode: number) => {
    const safe = Math.max(1, Math.floor(nextEpisode) || 1);
    setEpisode(safe);
    setTrailerMode(false);
    backdropRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleTrailer = () => {
    if (!youtubeKey) return;
    setTrailerMode((prev) => {
      const next = !prev;
      if (next) {
        backdropRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return next;
    });
  };

  const backdropArt = activeMovie.backdropUrl || activeMovie.posterUrl;
  const showSeasonPills = Boolean(detail?.seasons && detail.seasons.length > 0 && detail.seasons.length <= 8);
  const showEpisodePills = knownEpisodeCount > 0 && knownEpisodeCount <= MAX_EPISODE_PILLS;
  const crewMembers = detail?.crew || [];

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
            nextEpisodeLabel={nextEpisodeLabel}
            trailerKey={youtubeKey}
            trailerMode={trailerMode}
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
            onSelectServer={handleSelectServer}
            onCycleSource={cycleSource}
            onRetryPlayer={() => setPlayerRetryTick((v) => v + 1)}
            onTogglePopupShield={togglePopupShield}
            onToggleSave={() => onToggleSave(movie)}
            onToggleLightsOut={() => setLightsOut((v) => !v)}
            onToggleTrailer={youtubeKey ? handleToggleTrailer : undefined}
            onNextEpisode={nextEpisodeTarget ? handleNextEpisode : undefined}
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
          <Suspense
            fallback={
              <div className="nfp" role="status" aria-label="Loading player">
                <div className="nfp-spinner">
                  <Loader2 size={44} className="spin" />
                </div>
              </div>
            }
          >
            <LazyNetflixPlayer
              key={`${movie.source}:${movie.id}:${season}:${episode}:${playerStartAt}`}
              contentKey={movieKey(movie)}
              title={activeMovie.title}
              episodeLabel={
                mediaType === 'tv' ? `S${season}:E${episode}` : activeMovie.year ? String(activeMovie.year) : null
              }
              nextEpisodeLabel={nextEpisodeLabel}
              streams={streams}
              subtitles={detail?.subtitles || []}
              poster={activeMovie.backdropUrl || activeMovie.posterUrl}
              startAt={playerStartAt}
              onProgress={handlePlayerProgress}
              onNextEpisode={nextEpisodeTarget ? handleNextEpisode : undefined}
              onClose={() => setPlayerOpen(false)}
            />
          </Suspense>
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
                  onClick={() => handleEpisodeSelect(Math.max(1, episode - 1))}
                  title="Previous episode"
                >
                  <ChevronLeft size={14} />
                  Prev
                </button>
                <button
                  type="button"
                  className="mini-btn"
                  disabled={!nextEpisodeTarget}
                  onClick={handleNextEpisode}
                  title={nextEpisodeLabel ? `Next episode (${nextEpisodeLabel})` : 'Next episode'}
                >
                  Next
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>

            {seasonLoading ? (
              <div className="episode-rich-list" aria-busy="true" aria-label={`Loading Season ${season} episodes`}>
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="episode-card skeleton">
                    <div className="episode-still-box skeleton-shimmer" />
                    <div className="episode-card-body">
                      <div className="detail-skel-line short" />
                      <div className="detail-skel-line long" />
                    </div>
                  </div>
                ))}
              </div>
            ) : seasonEpisodes.length > 0 ? (
              <div className="episode-rich-list" role="list" aria-label={`Season ${season} episodes`}>
                {seasonEpisodes.map((ep) => {
                  const selected = episode === ep.episodeNumber;
                  return (
                    <button
                      key={ep.episodeNumber}
                      type="button"
                      role="listitem"
                      className={`episode-card${selected ? ' active' : ''}`}
                      aria-pressed={selected}
                      aria-label={`Season ${season} Episode ${ep.episodeNumber}: ${ep.name}`}
                      onClick={() => handleEpisodeSelect(ep.episodeNumber)}
                    >
                      <div className="episode-still-box">
                        {ep.stillUrl ? (
                          <img
                            src={ep.stillUrl}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            className="episode-still-img"
                          />
                        ) : (
                          <div className="episode-still-fallback" aria-hidden="true">
                            <Film size={20} />
                          </div>
                        )}
                        <span className="episode-still-num tabular">E{ep.episodeNumber}</span>
                        <span className="episode-still-play" aria-hidden="true">
                          <Play size={14} fill="currentColor" />
                        </span>
                      </div>

                      <div className="episode-card-body">
                        <div className="episode-card-head">
                          <span className="episode-card-title">
                            <span className="episode-card-idx tabular">{ep.episodeNumber}.</span> {ep.name}
                          </span>
                          <div className="episode-card-meta tabular">
                            {ep.runtimeMinutes ? (
                              <span className="episode-meta-item">
                                <Clock size={11} />
                                {ep.runtimeMinutes}m
                              </span>
                            ) : null}
                            {ep.rating ? (
                              <span className="episode-meta-item rating">
                                <Star size={11} fill="currentColor" />
                                {ep.rating.toFixed(1)}
                              </span>
                            ) : null}
                            {onQueueDownload ? (() => {
                              const epKey = downloadItemKey(activeMovie, season, ep.episodeNumber);
                              const epDownloaded = Boolean(downloadKeys?.has(epKey));
                              return (
                                <span
                                  role="button"
                                  tabIndex={0}
                                  className={`episode-dl-btn${epDownloaded ? ' is-done' : ''}`}
                                  title={epDownloaded ? 'In Downloads' : `Download S${season}:E${ep.episodeNumber}`}
                                  aria-label={epDownloaded ? `S${season}:E${ep.episodeNumber} in Downloads` : `Download S${season}:E${ep.episodeNumber}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onQueueDownload({
                                      movie: activeMovie,
                                      season,
                                      episode: ep.episodeNumber,
                                      episodeName: ep.name
                                    });
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      onQueueDownload({
                                        movie: activeMovie,
                                        season,
                                        episode: ep.episodeNumber,
                                        episodeName: ep.name
                                      });
                                    }
                                  }}
                                >
                                  {epDownloaded ? <Check size={12} /> : <Download size={12} />}
                                </span>
                              );
                            })() : null}
                          </div>
                        </div>
                        {ep.overview ? (
                          <p className="episode-card-overview">{ep.overview}</p>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : showEpisodePills ? (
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
                      onClick={() => handleEpisodeSelect(epNum)}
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
                    onChange={(e) => handleEpisodeSelect(Number(e.target.value))}
                    className="sort-select tabular tv-num-input"
                  />
                </label>
                {currentSeasonMeta ? (
                  <span className="shortcut-hint tabular">of {currentSeasonMeta.episodeCount}</span>
                ) : null}
                {seasonError ? <span className="shortcut-hint">{seasonError}</span> : null}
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
                <div className="theater-title-actions">
                  {onQueueDownload ? (() => {
                    const currentDlKey = downloadItemKey(
                      activeMovie,
                      mediaType === 'tv' ? season : undefined,
                      mediaType === 'tv' ? episode : undefined
                    );
                    const isDownloaded = Boolean(downloadKeys?.has(currentDlKey));
                    return (
                      <button
                        type="button"
                        className={`detail-trailer-btn${isDownloaded ? ' is-downloaded' : ''}`}
                        onClick={() =>
                          onQueueDownload({
                            movie: activeMovie,
                            season: mediaType === 'tv' ? season : undefined,
                            episode: mediaType === 'tv' ? episode : undefined,
                            episodeName:
                              mediaType === 'tv'
                                ? seasonEpisodes.find((ep) => ep.episodeNumber === episode)?.name || null
                                : null,
                            streamUrl: activeStream?.url || null
                          })
                        }
                      >
                        {isDownloaded ? <Check size={14} /> : <Download size={14} />}
                        {isDownloaded
                          ? 'In Downloads'
                          : mediaType === 'tv'
                            ? `Download S${season}:E${episode}`
                            : 'Download'}
                      </button>
                    );
                  })() : null}
                  {isTmdb && youtubeKey ? (
                    <button
                      type="button"
                      className={`detail-trailer-btn${trailerMode ? ' active' : ''}`}
                      onClick={handleToggleTrailer}
                    >
                      {trailerMode ? <Play size={14} fill="currentColor" /> : <Film size={14} />}
                      {trailerMode ? 'Back to Stream' : 'Watch Trailer'}
                    </button>
                  ) : null}
                </div>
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
                  {crewMembers.length > 0 ? (
                    <div className="fact-cast-block">
                      <div className="fact-label">Crew</div>
                      <div className="cast-list">
                        {crewMembers.map((member) => (
                          <span key={`${member.role}:${member.name}`} className="cast-chip crew-chip">
                            <span>{member.name}</span>
                            <small>{member.role}</small>
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : activeMovie.director ? (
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

export default TheaterModal;
