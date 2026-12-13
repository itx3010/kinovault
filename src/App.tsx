import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  Clapperboard,
  Film,
  Info,
  KeyRound,
  Link2,
  Moon,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Sun,
  Trash2,
  Tv,
  X
} from 'lucide-react';
import {
  fetchGenres,
  fetchProviderStatus,
  fetchTmdbDiscover,
  fetchTmdbTrending,
  fetchWatchMovies,
  hasSavedStaticTmdbKey,
  isStaticMode,
  searchTmdbCatalog,
  searchWatchMovies
} from './api';
import { ImdbPlayerTab } from './components/ImdbPlayerTab';
import { MovieCard } from './components/MovieCard';
import { PosterImage } from './components/PosterImage';
import { ProviderSettingsModal } from './components/ProviderSettingsModal';
import { TheaterModal } from './components/TheaterModal';
import {
  loadProgressMap,
  loadTheme,
  loadWatchlist,
  movieKey,
  removeProgressEntry,
  saveProgressEntry,
  saveTheme,
  saveWatchlist
} from './storage';
import type {
  CatalogSource,
  CatalogTab,
  GenreItem,
  MovieSummary,
  ProviderStatus,
  TmdbFilterItem,
  WatchProgress,
  WatchSort
} from './types';

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
}

const DEFAULT_TMDB_FILTERS: TmdbFilterItem[] = [
  { id: 'trending', label: 'Trending Today', mediaType: 'all', genreId: null },
  { id: 'movies', label: 'Popular Movies', mediaType: 'movie', genreId: null },
  { id: 'tv', label: 'Popular TV', mediaType: 'tv', genreId: null }
];

export function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => loadTheme());
  const [catalogSource, setCatalogSource] = useState<CatalogSource>(() =>
    isStaticMode && !hasSavedStaticTmdbKey() ? 'archive' : 'tmdb'
  );
  const [tab, setTab] = useState<CatalogTab>('catalog');
  const [tmdbFilterId, setTmdbFilterId] = useState('trending');
  const [watchGenre, setWatchGenre] = useState('featured');
  const [watchSort, setWatchSort] = useState<WatchSort>('popular');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const [tmdbFilters, setTmdbFilters] = useState<TmdbFilterItem[]>(DEFAULT_TMDB_FILTERS);
  const [watchGenres, setWatchGenres] = useState<GenreItem[]>([
    { id: 'featured', label: 'Featured Classics' }
  ]);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null);

  const [movies, setMovies] = useState<MovieSummary[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [heroIndex, setHeroIndex] = useState(0);

  const [watchlist, setWatchlist] = useState<MovieSummary[]>(() => loadWatchlist());
  const [progressMap, setProgressMap] = useState<Record<string, WatchProgress>>(() => loadProgressMap());
  const [selectedMovie, setSelectedMovie] = useState<MovieSummary | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === '/' && !selectedMovie && !settingsOpen) {
        const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
        if (activeTag && ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeTag)) return;
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedMovie, settingsOpen]);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([fetchGenres(controller.signal), fetchProviderStatus(controller.signal)])
      .then(([g, p]) => {
        if (g.watch?.length) setWatchGenres(g.watch);
        if (g.tmdb?.length) setTmdbFilters(g.tmdb);
        setProviderStatus(p);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  const activeTmdbFilter = useMemo(
    () => tmdbFilters.find((f) => f.id === tmdbFilterId) || tmdbFilters[0] || DEFAULT_TMDB_FILTERS[0],
    [tmdbFilters, tmdbFilterId]
  );

  const loadCatalog = useCallback(
    async (targetPage: number, append: boolean, signal?: AbortSignal) => {
      if (tab === 'watchlist' || tab === 'imdb') {
        setLoading(false);
        setError(null);
        return;
      }

      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        let data;
        if (catalogSource === 'tmdb') {
          if (debouncedQuery) {
            data = await searchTmdbCatalog(debouncedQuery, targetPage, signal);
          } else if (activeTmdbFilter.mediaType === 'all') {
            data = await fetchTmdbTrending(targetPage, signal);
          } else {
            data = await fetchTmdbDiscover(
              {
                type: activeTmdbFilter.mediaType,
                genre: activeTmdbFilter.genreId,
                page: targetPage
              },
              signal
            );
          }
        } else {
          data = debouncedQuery
            ? await searchWatchMovies(debouncedQuery, targetPage, signal)
            : await fetchWatchMovies({ genre: watchGenre, sort: watchSort, page: targetPage }, signal);
        }

        if (signal?.aborted) return;

        setMovies((prev) => {
          if (!append) return data.movies;
          const existing = new Set(prev.map(movieKey));
          const fresh = data.movies.filter((m) => !existing.has(movieKey(m)));
          return [...prev, ...fresh];
        });
        setTotalCount(data.total);
        setPage(targetPage);
        setTotalPages(data.totalPages || 1);
        if (!append) setHeroIndex(0);
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : 'Unable to load catalog.');
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [tab, catalogSource, debouncedQuery, activeTmdbFilter, watchGenre, watchSort]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadCatalog(1, false, controller.signal);
    return () => controller.abort();
  }, [loadCatalog]);

  const savedKeys = useMemo(() => new Set(watchlist.map(movieKey)), [watchlist]);

  const toggleWatchlist = useCallback((movie: MovieSummary) => {
    setWatchlist((prev) => {
      const key = movieKey(movie);
      const exists = prev.some((item) => movieKey(item) === key);
      const next = exists ? prev.filter((item) => movieKey(item) !== key) : [movie, ...prev];
      saveWatchlist(next);
      return next;
    });
  }, []);

  const handleProgressUpdate = useCallback((movie: MovieSummary, currentTime: number, duration: number) => {
    setProgressMap(saveProgressEntry(movie, currentTime, duration));
  }, []);

  const handleRemoveProgress = useCallback((key: string) => {
    setProgressMap(removeProgressEntry(key));
  }, []);

  const continueWatchingList = useMemo(
    () =>
      Object.entries(progressMap)
        .map(([key, item]) => ({ key, ...item }))
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 4),
    [progressMap]
  );

  const visibleMovies = useMemo(() => {
    if (tab !== 'watchlist') return movies;
    if (!debouncedQuery) return watchlist;
    const q = debouncedQuery.toLowerCase();
    return watchlist.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.director.toLowerCase().includes(q) ||
        m.genres.some((g) => g.toLowerCase().includes(q))
    );
  }, [tab, movies, watchlist, debouncedQuery]);

  const showHero = tab === 'catalog' && !debouncedQuery && !loading && !error && movies.length > 0;
  const heroCandidates = showHero ? movies.slice(0, 4) : [];
  const heroMovie = heroCandidates[heroIndex] || heroCandidates[0] || null;

  const activeProviderLabel =
    tab === 'imdb'
      ? providerStatus?.tmdbConfigured
        ? 'TMDB /3/find'
        : 'TMDB Key Needed'
      : catalogSource === 'tmdb'
        ? providerStatus?.tmdbConfigured
          ? 'TMDB Live'
          : 'TMDB Key Needed'
        : 'Internet Archive';

  const switchCatalogSource = (nextSource: CatalogSource) => {
    setCatalogSource(nextSource);
    setTab('catalog');
  };

  return (
    <>
      <header className="topbar">
        <div className="container topbar-inner">
          <div className="topbar-left">
            <button
              type="button"
              className="brand"
              onClick={() => {
                setTab('catalog');
                setTmdbFilterId('trending');
                setWatchGenre('featured');
                setSearchInput('');
                setDebouncedQuery('');
              }}
            >
              <span className="brand-mark">
                <Play size={14} fill="currentColor" />
              </span>
              <span className="brand-name">KinoVault</span>
            </button>

            <div className="catalog-toggle" role="group" aria-label="Catalog source">
              <button
                type="button"
                className="catalog-toggle-btn"
                aria-pressed={tab === 'catalog' && catalogSource === 'tmdb'}
                onClick={() => switchCatalogSource('tmdb')}
              >
                <Clapperboard size={14} />
                TMDB
              </button>
              <button
                type="button"
                className="catalog-toggle-btn"
                aria-pressed={tab === 'catalog' && catalogSource === 'archive'}
                onClick={() => switchCatalogSource('archive')}
              >
                <Film size={14} />
                Internet Archive
              </button>
            </div>

            <nav className="nav-tabs" aria-label="Utility sections">
              <button
                type="button"
                className="nav-tab"
                aria-current={tab === 'imdb' ? 'page' : undefined}
                onClick={() => setTab('imdb')}
              >
                <Link2 size={15} />
                IMDb Player
              </button>
              <button
                type="button"
                className="nav-tab"
                aria-current={tab === 'watchlist' ? 'page' : undefined}
                onClick={() => setTab('watchlist')}
              >
                <Bookmark size={15} />
                Watchlist
                {watchlist.length > 0 ? (
                  <span className="tab-count tabular">{watchlist.length}</span>
                ) : null}
              </button>
            </nav>
          </div>

          <div className="topbar-right">
            {tab !== 'imdb' ? (
              <div className="search-shell">
                <span className="search-icon">
                  <Search size={15} />
                </span>
                <input
                  ref={searchRef}
                  type="search"
                  className="search-input"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder={
                    tab === 'watchlist'
                      ? 'Filter your watchlist...'
                      : catalogSource === 'tmdb'
                        ? 'Search TMDB movies & TV...'
                        : 'Search 22,000+ playable films...'
                  }
                  aria-label="Search movies and TV shows"
                />
                {searchInput ? (
                  <button
                    type="button"
                    className="search-clear"
                    onClick={() => {
                      setSearchInput('');
                      setDebouncedQuery('');
                      searchRef.current?.focus();
                    }}
                    aria-label="Clear search"
                    title="Clear search"
                  >
                    <X size={14} />
                  </button>
                ) : (
                  <span className="search-kbd" aria-hidden="true">
                    /
                  </span>
                )}
              </div>
            ) : null}

            <button
              type="button"
              className="provider-pill"
              onClick={() => setSettingsOpen(true)}
              title="Configure TMDB API key and live providers"
            >
              <span className="live-dot" />
              <span>{activeProviderLabel}</span>
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </div>
      </header>

      <main className="container main-content">
        {tab === 'imdb' ? (
          <ImdbPlayerTab providerStatus={providerStatus} />
        ) : (
          <>
            {loading && !debouncedQuery && tab !== 'watchlist' ? (
              <div className="skeleton" style={{ height: 410, marginBottom: 32, borderRadius: 16 }} />
            ) : null}

            {showHero && heroMovie ? (
              <section className="hero-section" aria-label="Featured spotlight">
                {heroMovie.backdropUrl || heroMovie.posterUrl ? (
                  <img
                    src={heroMovie.backdropUrl || heroMovie.posterUrl || ''}
                    alt=""
                    aria-hidden="true"
                    className="hero-backdrop"
                  />
                ) : null}
                <div className="hero-scrim-h" />
                <div className="hero-scrim-v" />

                <div className="hero-copy">
                  <div className="hero-eyebrow">
                    <span
                      className={`hero-badge${
                        heroMovie.source === 'tmdb'
                          ? heroMovie.mediaType === 'tv'
                            ? ' tv'
                            : ''
                          : heroMovie.playbackType === 'full_movie'
                            ? ''
                            : ' trailer'
                      }`}
                    >
                      {heroMovie.source === 'tmdb' ? (
                        <>
                          {heroMovie.mediaType === 'tv' ? <Tv size={11} /> : <Film size={11} />}
                          {heroMovie.mediaType === 'tv' ? 'TMDB · TV Series' : 'TMDB · Movie'}
                        </>
                      ) : (
                        'Free Full Movie · Internet Archive'
                      )}
                    </span>
                    <span className="tabular">Spotlight #{heroIndex + 1}</span>
                  </div>

                  <h1 className="hero-title">{heroMovie.title}</h1>

                  <div className="hero-meta">
                    {heroMovie.year ? <span className="tabular">{heroMovie.year}</span> : null}
                    {heroMovie.genres[0] ? (
                      <>
                        <span className="meta-sep">•</span>
                        <span>{heroMovie.genres[0]}</span>
                      </>
                    ) : null}
                    {heroMovie.rating ? (
                      <>
                        <span className="meta-sep">•</span>
                        <span className="rating-inline tabular">
                          <Star size={14} fill="currentColor" />
                          {heroMovie.rating.toFixed(1)}
                        </span>
                      </>
                    ) : null}
                  </div>

                  <p className="hero-summary">{heroMovie.summary}</p>

                  <div className="hero-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setSelectedMovie(heroMovie)}
                    >
                      <Play size={16} fill="currentColor" />
                      {heroMovie.source === 'tmdb'
                        ? heroMovie.mediaType === 'tv'
                          ? 'Watch Series'
                          : 'Watch Movie'
                        : 'Watch Full Movie'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost-hero"
                      onClick={() => toggleWatchlist(heroMovie)}
                    >
                      <Bookmark size={16} fill={savedKeys.has(movieKey(heroMovie)) ? 'currentColor' : 'none'} />
                      {savedKeys.has(movieKey(heroMovie)) ? 'In Watchlist' : 'Watchlist'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost-hero"
                      onClick={() => setSelectedMovie(heroMovie)}
                    >
                      <Info size={16} />
                      Details
                    </button>
                  </div>
                </div>

                <aside className="hero-rail" aria-label="Up next in spotlight">
                  <div className="hero-rail-label">Up Next</div>
                  {heroCandidates.map((item, idx) => (
                    <button
                      key={movieKey(item)}
                      type="button"
                      className="hero-rail-item"
                      aria-selected={idx === heroIndex}
                      onClick={() => setHeroIndex(idx)}
                    >
                      <div className="hero-rail-thumb">
                        <PosterImage src={item.posterUrl} title={item.title} year={item.year} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div className="hero-rail-title">{item.title}</div>
                        <div className="hero-rail-sub tabular">
                          {item.mediaType === 'tv' ? 'TV' : item.year || 'Film'} · {item.genres[0] || 'Catalog'}
                        </div>
                      </div>
                    </button>
                  ))}
                </aside>
              </section>
            ) : null}

            {tab === 'catalog' && catalogSource === 'archive' && !debouncedQuery && continueWatchingList.length > 0 ? (
              <section className="continue-section" aria-label="Continue watching">
                <div className="section-header">
                  <h2 className="section-title">Continue Watching</h2>
                  <span className="section-sub">Saved locally in your browser</span>
                </div>
                <div className="continue-grid">
                  {continueWatchingList.map((entry) => {
                    const pct = Math.min(100, Math.round((entry.currentTime / entry.duration) * 100));
                    const remaining = Math.max(60, entry.duration - entry.currentTime);
                    return (
                      <div key={entry.key} className="continue-card">
                        <div className="continue-thumb" onClick={() => setSelectedMovie(entry.movie)}>
                          <PosterImage src={entry.movie.posterUrl} title={entry.movie.title} />
                        </div>
                        <div className="continue-info" onClick={() => setSelectedMovie(entry.movie)}>
                          <div className="continue-title" title={entry.movie.title}>
                            {entry.movie.title}
                          </div>
                          <div className="continue-time tabular">{formatClock(remaining)} left</div>
                          <div className="progress-track">
                            <div className="progress-fill" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={`Remove ${entry.movie.title} from Continue Watching`}
                          title="Dismiss"
                          onClick={() => handleRemoveProgress(entry.key)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {tab !== 'watchlist' ? (
              <section className="controls-bar" aria-label="Filter and sort catalog">
                {debouncedQuery ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <h2 className="section-title">Results for &ldquo;{debouncedQuery}&rdquo;</h2>
                    <button
                      type="button"
                      className="mini-btn"
                      onClick={() => {
                        setSearchInput('');
                        setDebouncedQuery('');
                      }}
                    >
                      Clear
                    </button>
                  </div>
                ) : catalogSource === 'tmdb' ? (
                  <div className="genre-strip" role="group" aria-label="Filter TMDB catalog">
                    {tmdbFilters.map((filter) => (
                      <button
                        key={filter.id}
                        type="button"
                        className="genre-chip"
                        aria-pressed={tmdbFilterId === filter.id}
                        onClick={() => setTmdbFilterId(filter.id)}
                      >
                        {filter.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="genre-strip" role="group" aria-label="Filter by genre">
                    {watchGenres.map((genre) => (
                      <button
                        key={genre.id}
                        type="button"
                        className="genre-chip"
                        aria-pressed={watchGenre === genre.id}
                        onClick={() => setWatchGenre(genre.id)}
                      >
                        {genre.label}
                      </button>
                    ))}
                  </div>
                )}

                <div className="controls-right">
                  {!loading && !error ? (
                    <span className="result-count tabular">
                      {totalCount.toLocaleString()} {totalCount === 1 ? 'title' : 'titles'}
                    </span>
                  ) : null}

                  {catalogSource === 'archive' && !debouncedQuery ? (
                    <select
                      aria-label="Sort movies"
                      className="sort-select"
                      value={watchSort}
                      onChange={(e) => setWatchSort(e.target.value as WatchSort)}
                    >
                      <option value="popular">Most Watched</option>
                      <option value="rating">Top Rated</option>
                      <option value="newest">Newest</option>
                      <option value="title">Title A–Z</option>
                    </select>
                  ) : null}
                </div>
              </section>
            ) : (
              <div className="section-header">
                <h2 className="section-title">Your Watchlist</h2>
                <span className="section-sub tabular">{visibleMovies.length} saved</span>
              </div>
            )}

            {error ? (
              <div className="state-panel" role="alert">
                <div className="state-icon error">
                  <AlertCircle size={22} />
                </div>
                <h3 className="state-title">Could not load catalog</h3>
                <p className="state-desc">{error}</p>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                  <button type="button" className="btn btn-primary" onClick={() => loadCatalog(1, false)}>
                    <RefreshCw size={15} />
                    Try again
                  </button>
                  {catalogSource === 'tmdb' && !providerStatus?.tmdbConfigured ? (
                    <button type="button" className="btn btn-secondary" onClick={() => setSettingsOpen(true)}>
                      <KeyRound size={15} />
                      Configure TMDB Key
                    </button>
                  ) : null}
                </div>
              </div>
            ) : loading ? (
              <div className="movie-grid" aria-busy="true" aria-label="Loading titles">
                {Array.from({ length: 12 }).map((_, idx) => (
                  <div key={idx} className="movie-card">
                    <div className="skeleton" style={{ aspectRatio: '2 / 3' }} />
                    <div className="skeleton" style={{ height: 14, width: '78%' }} />
                    <div className="skeleton" style={{ height: 12, width: '48%' }} />
                  </div>
                ))}
              </div>
            ) : visibleMovies.length === 0 ? (
              <div className="state-panel">
                <div className="state-icon">
                  {tab === 'watchlist' ? <Bookmark size={22} /> : <Sparkles size={22} />}
                </div>
                <h3 className="state-title">
                  {tab === 'watchlist' ? 'Your watchlist is empty' : 'No matching titles found'}
                </h3>
                <p className="state-desc">
                  {tab === 'watchlist'
                    ? 'Bookmark any movie or TV series from TMDB or Internet Archive to keep it ready for later.'
                    : 'Try another title, switch between TMDB and Internet Archive, or clear your search.'}
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    if (tab === 'watchlist') {
                      setTab('catalog');
                    } else {
                      setSearchInput('');
                      setDebouncedQuery('');
                    }
                  }}
                >
                  {tab === 'watchlist' ? 'Browse Catalog' : 'Reset Search'}
                </button>
              </div>
            ) : (
              <>
                <div className="movie-grid">
                  {visibleMovies.map((movie) => {
                    const key = movieKey(movie);
                    return (
                      <MovieCard
                        key={key}
                        movie={movie}
                        saved={savedKeys.has(key)}
                        progress={progressMap[key]}
                        onSelect={setSelectedMovie}
                        onToggleSave={toggleWatchlist}
                      />
                    );
                  })}
                </div>

                {tab !== 'watchlist' && page < totalPages ? (
                  <div className="load-more-row">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={loadingMore}
                      onClick={() => loadCatalog(page + 1, true)}
                    >
                      {loadingMore ? 'Loading more titles...' : 'Load more'}
                    </button>
                  </div>
                ) : null}
              </>
            )}
          </>
        )}
      </main>

      <footer className="footer">
        <div className="container footer-inner">
          <span>
            KinoVault · Unified TMDB catalog + configurable multi-server player · Public-domain full films via Internet Archive
          </span>
          <button
            type="button"
            className="link-inline"
            style={{ background: 'none', border: 'none', padding: 0 }}
            onClick={() => setSettingsOpen(true)}
          >
            Configure API Sources
          </button>
        </div>
      </footer>

      {selectedMovie ? (
        <TheaterModal
          movie={selectedMovie}
          saved={savedKeys.has(movieKey(selectedMovie))}
          savedProgress={progressMap[movieKey(selectedMovie)]}
          onClose={() => setSelectedMovie(null)}
          onToggleSave={toggleWatchlist}
          onProgressUpdate={handleProgressUpdate}
          onSelectRelated={(related) => setSelectedMovie(related)}
        />
      ) : null}

      {settingsOpen ? (
        <ProviderSettingsModal
          status={providerStatus}
          onClose={() => setSettingsOpen(false)}
          onUpdated={(next) => {
            setProviderStatus(next);
            if (tab === 'catalog' && catalogSource === 'tmdb') loadCatalog(1, false);
          }}
        />
      ) : null}
    </>
  );
}
