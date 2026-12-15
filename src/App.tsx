import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  Check,
  Clock,
  Info,
  KeyRound,
  Play,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Star,
  X
} from 'lucide-react';
import {
  clearTop10Cache,
  fetchProviderStatus,
  fetchTmdbDiscover,
  fetchTmdbTrending,
  searchTmdbCatalog
} from './api';
import { CatalogRow } from './components/CatalogRow';
import { ContinueWatchingRow } from './components/ContinueWatchingRow';
import { MovieCard } from './components/MovieCard';
import { ProviderSettingsModal } from './components/ProviderSettingsModal';
import { TheaterModal } from './components/TheaterModal';
import { Top10Row } from './components/Top10Row';
import {
  loadProgressMap,
  loadWatchlist,
  movieKey,
  recordWatchOpen,
  removeProgressEntry,
  saveProgressEntry,
  saveWatchlist
} from './storage';
import type {
  CatalogTab,
  MovieListResponse,
  MovieSummary,
  ProviderStatus,
  WatchProgress
} from './types';

interface RowDefinition {
  id: string;
  title: string;
  variant?: 'landscape' | 'top10';
  load: (signal?: AbortSignal) => Promise<MovieListResponse>;
}

interface LoadedRow {
  id: string;
  title: string;
  variant: 'landscape' | 'top10';
  movies: MovieSummary[];
}

interface GenreOption {
  id: string;
  label: string;
}

const MOVIE_GENRE_OPTIONS: GenreOption[] = [
  { id: '', label: 'All Genres' },
  { id: '28', label: 'Action' },
  { id: '12', label: 'Adventure' },
  { id: '16', label: 'Animation' },
  { id: '35', label: 'Comedy' },
  { id: '80', label: 'Crime' },
  { id: '99', label: 'Documentary' },
  { id: '18', label: 'Drama' },
  { id: '14', label: 'Fantasy' },
  { id: '27', label: 'Horror' },
  { id: '9648', label: 'Mystery' },
  { id: '10749', label: 'Romance' },
  { id: '878', label: 'Sci-Fi' },
  { id: '53', label: 'Thriller' }
];

const TV_GENRE_OPTIONS: GenreOption[] = [
  { id: '', label: 'All Genres' },
  { id: '10759', label: 'Action & Adventure' },
  { id: '16', label: 'Animation' },
  { id: '35', label: 'Comedy' },
  { id: '80', label: 'Crime' },
  { id: '99', label: 'Documentary' },
  { id: '18', label: 'Drama' },
  { id: '9648', label: 'Mystery' },
  { id: '10765', label: 'Sci-Fi & Fantasy' }
];

const NAV_ITEMS: { id: CatalogTab; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'tv', label: 'TV Shows' },
  { id: 'movies', label: 'Movies' },
  { id: 'new', label: 'New & Popular' },
  { id: 'mylist', label: 'My List' }
];

const HERO_ROTATE_MS = 8500;

function formatRuntime(minutes: number | null | undefined): string | null {
  if (!minutes || minutes <= 0) return null;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
}

function getRowsForTab(tab: CatalogTab): RowDefinition[] {
  if (tab === 'tv') {
    return [
      { id: 'tv-popular', title: 'Popular TV Shows', load: (s) => fetchTmdbDiscover({ type: 'tv', page: 1 }, s) },
      { id: 'tv-scifi', title: 'Sci-Fi & Fantasy TV', load: (s) => fetchTmdbDiscover({ type: 'tv', genre: 10765, page: 1 }, s) },
      { id: 'tv-crime', title: 'Crime & Mystery TV', load: (s) => fetchTmdbDiscover({ type: 'tv', genre: 80, page: 1 }, s) },
      { id: 'tv-drama', title: 'Acclaimed Dramas', load: (s) => fetchTmdbDiscover({ type: 'tv', genre: 18, page: 1 }, s) },
      { id: 'tv-comedy', title: 'Comedy Series', load: (s) => fetchTmdbDiscover({ type: 'tv', genre: 35, page: 1 }, s) },
      { id: 'tv-anim', title: 'Animated Series', load: (s) => fetchTmdbDiscover({ type: 'tv', genre: 16, page: 1 }, s) }
    ];
  }

  if (tab === 'movies') {
    return [
      { id: 'mov-popular', title: 'Popular Movies', load: (s) => fetchTmdbDiscover({ type: 'movie', page: 1 }, s) },
      { id: 'mov-action', title: 'Action & Adventure', load: (s) => fetchTmdbDiscover({ type: 'movie', genre: 28, page: 1 }, s) },
      { id: 'mov-scifi', title: 'Sci-Fi & Fantasy', load: (s) => fetchTmdbDiscover({ type: 'movie', genre: 878, page: 1 }, s) },
      { id: 'mov-thriller', title: 'Thrillers', load: (s) => fetchTmdbDiscover({ type: 'movie', genre: 53, page: 1 }, s) },
      { id: 'mov-drama', title: 'Drama', load: (s) => fetchTmdbDiscover({ type: 'movie', genre: 18, page: 1 }, s) },
      { id: 'mov-comedy', title: 'Comedy', load: (s) => fetchTmdbDiscover({ type: 'movie', genre: 35, page: 1 }, s) },
      { id: 'mov-horror', title: 'Horror', load: (s) => fetchTmdbDiscover({ type: 'movie', genre: 27, page: 1 }, s) }
    ];
  }

  if (tab === 'new') {
    return [
      { id: 'new-trending', title: 'Trending Today', load: (s) => fetchTmdbTrending(1, s) },
      { id: 'new-movies', title: 'New & Trending Movies', load: (s) => fetchTmdbDiscover({ type: 'movie', sort: 'popularity.desc', page: 1 }, s) },
      { id: 'new-tv', title: 'Binge-Worthy TV Shows', load: (s) => fetchTmdbDiscover({ type: 'tv', sort: 'popularity.desc', page: 1 }, s) },
      { id: 'new-top-rated', title: 'Critically Acclaimed', load: (s) => fetchTmdbDiscover({ type: 'movie', sort: 'vote_average.desc', page: 1 }, s) }
    ];
  }

  return [
    { id: 'home-trending', title: 'Trending Now', load: (s) => fetchTmdbTrending(1, s) },
    { id: 'home-tv', title: 'Popular TV Shows', load: (s) => fetchTmdbDiscover({ type: 'tv', page: 1 }, s) },
    { id: 'home-action', title: 'Action & Adventure', load: (s) => fetchTmdbDiscover({ type: 'movie', genre: 28, page: 1 }, s) },
    { id: 'home-scifi', title: 'Sci-Fi & Fantasy', load: (s) => fetchTmdbDiscover({ type: 'movie', genre: 878, page: 1 }, s) },
    { id: 'home-thriller', title: 'Thrillers & Crime', load: (s) => fetchTmdbDiscover({ type: 'movie', genre: 53, page: 1 }, s) },
    { id: 'home-comedy', title: 'Comedy', load: (s) => fetchTmdbDiscover({ type: 'movie', genre: 35, page: 1 }, s) },
    { id: 'home-anim', title: 'Animation', load: (s) => fetchTmdbDiscover({ type: 'movie', genre: 16, page: 1 }, s) },
    { id: 'home-horror', title: 'Horror', load: (s) => fetchTmdbDiscover({ type: 'movie', genre: 27, page: 1 }, s) }
  ];
}

export function App() {
  const [tab, setTab] = useState<CatalogTab>('home');
  const [selectedGenre, setSelectedGenre] = useState('');
  const [scrolled, setScrolled] = useState(false);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const [rows, setRows] = useState<LoadedRow[]>([]);
  const [rowsLoading, setRowsLoading] = useState(true);
  const [rowsError, setRowsError] = useState<string | null>(null);
  const [heroIndex, setHeroIndex] = useState(0);

  const [gridMovies, setGridMovies] = useState<MovieSummary[]>([]);
  const [gridPage, setGridPage] = useState(1);
  const [gridTotalPages, setGridTotalPages] = useState(1);
  const [gridLoading, setGridLoading] = useState(false);
  const [gridLoadingMore, setGridLoadingMore] = useState(false);
  const [gridError, setGridError] = useState<string | null>(null);

  const [watchlist, setWatchlist] = useState<MovieSummary[]>(() => loadWatchlist());
  const [progressMap, setProgressMap] = useState<Record<string, WatchProgress>>(() => loadProgressMap());
  const [selectedMovie, setSelectedMovie] = useState<MovieSummary | null>(null);
  const [modalFocusDetails, setModalFocusDetails] = useState(false);
  const [heroPaused, setHeroPaused] = useState(false);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const rowsCacheRef = useRef<Map<CatalogTab, LoadedRow[]>>(new Map());

  const openMovieModal = useCallback((movie: MovieSummary, focusDetails = false) => {
    setModalFocusDetails(focusDetails);
    setSelectedMovie(movie);
  }, []);

  const handleSelectMovie = useCallback(
    (movie: MovieSummary) => {
      openMovieModal(movie, false);
    },
    [openMovieModal]
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'dark');
  }, []);

  useEffect(() => {
    const locked = Boolean(selectedMovie) || settingsOpen;
    if (!locked) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [selectedMovie, settingsOpen]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 18);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchProviderStatus(controller.signal)
      .then((status) => setProviderStatus(status))
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 280);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (selectedMovie || settingsOpen) return;
      const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
      if (e.key === '/' && (!activeTag || !['INPUT', 'TEXTAREA', 'SELECT'].includes(activeTag))) {
        e.preventDefault();
        setSearchOpen(true);
        requestAnimationFrame(() => searchInputRef.current?.focus());
      } else if (e.key === 'Escape' && searchOpen && !searchInput) {
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedMovie, settingsOpen, searchOpen, searchInput]);

  const isSearching = Boolean(debouncedQuery);
  const isGenreFiltered = !isSearching && (tab === 'movies' || tab === 'tv') && Boolean(selectedGenre);

  useEffect(() => {
    if (isSearching || isGenreFiltered || tab === 'mylist') return;

    const cached = rowsCacheRef.current.get(tab);
    if (cached && cached.length > 0 && reloadTick === 0) {
      setRows(cached);
      setRowsLoading(false);
      setRowsError(null);
      setHeroIndex(0);
      return;
    }

    const controller = new AbortController();
    setRowsLoading(true);
    setRowsError(null);

    const defs = getRowsForTab(tab);
    Promise.allSettled(defs.map((def) => def.load(controller.signal)))
      .then((results) => {
        if (controller.signal.aborted) return;

        const loaded: LoadedRow[] = [];
        let firstError: string | null = null;

        results.forEach((res, idx) => {
          if (res.status === 'fulfilled' && res.value.movies.length > 0) {
            const variant = defs[idx].variant || 'landscape';
            loaded.push({
              id: defs[idx].id,
              title: defs[idx].title,
              variant,
              movies: res.value.movies
            });
          } else if (res.status === 'rejected' && !firstError) {
            firstError = res.reason instanceof Error ? res.reason.message : 'Unable to load catalog.';
          }
        });

        if (loaded.length === 0) {
          setRows([]);
          setRowsError(firstError || 'Unable to load catalog.');
        } else {
          rowsCacheRef.current.set(tab, loaded);
          setRows(loaded);
          setRowsError(null);
          setHeroIndex(0);
        }
        setRowsLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setRowsError(err instanceof Error ? err.message : 'Unable to load catalog.');
        setRowsLoading(false);
      });

    return () => controller.abort();
  }, [tab, isSearching, isGenreFiltered, reloadTick]);

  const loadGrid = useCallback(
    async (targetPage: number, append: boolean, signal?: AbortSignal) => {
      if (!isSearching && !isGenreFiltered) return;

      if (append) setGridLoadingMore(true);
      else setGridLoading(true);
      setGridError(null);

      try {
        const data = isSearching
          ? await searchTmdbCatalog(debouncedQuery, targetPage, signal)
          : await fetchTmdbDiscover(
              {
                type: tab === 'tv' ? 'tv' : 'movie',
                genre: selectedGenre,
                page: targetPage
              },
              signal
            );

        if (signal?.aborted) return;

        setGridMovies((prev) => {
          if (!append) return data.movies;
          const existing = new Set(prev.map(movieKey));
          const fresh = data.movies.filter((m) => !existing.has(movieKey(m)));
          return [...prev, ...fresh];
        });
        setGridPage(targetPage);
        setGridTotalPages(data.totalPages || 1);
      } catch (err) {
        if (signal?.aborted) return;
        setGridError(err instanceof Error ? err.message : 'Unable to load results.');
      } finally {
        if (!signal?.aborted) {
          setGridLoading(false);
          setGridLoadingMore(false);
        }
      }
    },
    [isSearching, isGenreFiltered, debouncedQuery, tab, selectedGenre]
  );

  useEffect(() => {
    if (!isSearching && !isGenreFiltered) return;
    const controller = new AbortController();
    loadGrid(1, false, controller.signal);
    return () => controller.abort();
  }, [isSearching, isGenreFiltered, loadGrid, reloadTick]);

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

  const handleRecordOpen = useCallback((movie: MovieSummary, options?: { season?: number; episode?: number }) => {
    setProgressMap(recordWatchOpen(movie, options));
  }, []);

  const handleRemoveProgress = useCallback((key: string) => {
    setProgressMap(removeProgressEntry(key));
  }, []);

  const heroCandidates = useMemo(() => {
    const primary = rows[0]?.movies || [];
    const withBackdrop = primary.filter((m) => Boolean(m.backdropUrl));
    return (withBackdrop.length > 0 ? withBackdrop : primary).slice(0, 5);
  }, [rows]);

  const heroMovie = heroCandidates[heroIndex] || heroCandidates[0] || null;

  const showHero = !isSearching && !isGenreFiltered && tab !== 'mylist' && !rowsLoading && !rowsError && Boolean(heroMovie);
  const solidHeader = scrolled || isSearching || isGenreFiltered || tab === 'mylist' || !showHero;

  useEffect(() => {
    if (!showHero || heroCandidates.length <= 1 || heroPaused || selectedMovie || settingsOpen) return;
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    const timer = window.setInterval(() => {
      setHeroIndex((prev) => (prev + 1) % heroCandidates.length);
    }, HERO_ROTATE_MS);
    return () => window.clearInterval(timer);
  }, [showHero, heroCandidates.length, heroPaused, selectedMovie, settingsOpen]);

  const genreOptions = tab === 'tv' ? TV_GENRE_OPTIONS : MOVIE_GENRE_OPTIONS;
  const activeGenreLabel = genreOptions.find((g) => g.id === selectedGenre)?.label || '';

  const handleTabChange = (nextTab: CatalogTab) => {
    setTab(nextTab);
    setSelectedGenre('');
    setSearchInput('');
    setDebouncedQuery('');
    setSearchOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openSearch = () => {
    setSearchOpen(true);
    requestAnimationFrame(() => searchInputRef.current?.focus());
  };

  const clearSearch = () => {
    setSearchInput('');
    setDebouncedQuery('');
    searchInputRef.current?.focus();
  };

  const handleRetry = () => {
    rowsCacheRef.current.clear();
    clearTop10Cache();
    setReloadTick((v) => v + 1);
  };

  const handleJumpTop10 = () => {
    const needsHome = tab !== 'home' || Boolean(searchInput) || Boolean(debouncedQuery) || Boolean(selectedGenre);
    if (needsHome) {
      setTab('home');
      setSelectedGenre('');
      setSearchInput('');
      setDebouncedQuery('');
      setSearchOpen(false);
    }
    window.setTimeout(() => {
      document.getElementById('top10-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, needsHome ? 120 : 0);
  };

  return (
    <div className="nf-app">
      <header className={`nf-header${solidHeader ? ' solid' : ''}`}>
        <div className="nf-header-left">
          <button
            type="button"
            className="nf-logo"
            onClick={() => handleTabChange('home')}
            aria-label="KinoVault Home"
          >
            KINOVAULT
          </button>

          <nav className="nf-nav" aria-label="Main navigation">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="nf-nav-link"
                aria-current={!isSearching && tab === item.id ? 'page' : undefined}
                onClick={() => handleTabChange(item.id)}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              className="nf-nav-link"
              onClick={handleJumpTop10}
            >
              Top 10
            </button>
          </nav>
        </div>

        <div className="nf-header-right">
          <div className={`nf-search${searchOpen || searchInput ? ' open' : ''}`}>
            <button
              type="button"
              className="nf-search-trigger"
              aria-label="Search titles"
              title="Search (/)"
              onClick={() => {
                if (searchOpen && !searchInput) setSearchOpen(false);
                else openSearch();
              }}
            >
              <Search size={19} />
            </button>
            <input
              ref={searchInputRef}
              type="text"
              className="nf-search-input"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => {
                if (!searchInput.trim()) setSearchOpen(false);
              }}
              placeholder="Titles, genres..."
              aria-label="Search movies and TV shows"
            />
            {searchInput ? (
              <button
                type="button"
                className="nf-search-clear"
                aria-label="Clear search"
                title="Clear search"
                onMouseDown={(e) => e.preventDefault()}
                onClick={clearSearch}
              >
                <X size={16} />
              </button>
            ) : null}
          </div>

          <button
            type="button"
            className="nf-header-icon-btn"
            aria-label="API and player settings"
            title="API & Player Settings"
            onClick={() => setSettingsOpen(true)}
          >
            <SlidersHorizontal size={18} />
          </button>
        </div>
      </header>

      <main className="nf-main">
        {isSearching ? (
          <section className="nf-grid-page" aria-label="Search results">
            <div className="nf-grid-header">
              <div className="nf-grid-heading">
                <span className="nf-grid-kicker">Explore titles related to:</span>
                <h1 className="nf-page-title">{debouncedQuery}</h1>
              </div>
              <button type="button" className="nf-ghost-btn" onClick={() => {
                setSearchInput('');
                setDebouncedQuery('');
                setSearchOpen(false);
              }}>
                Clear search
              </button>
            </div>

            {gridError ? (
              <div className="nf-state-panel" role="alert">
                <AlertCircle size={26} />
                <h3>Could not load search results</h3>
                <p>{gridError}</p>
                <div className="nf-state-actions">
                  <button type="button" className="nf-play-btn" onClick={handleRetry}>
                    <RefreshCw size={16} />
                    Try again
                  </button>
                  {!providerStatus?.tmdbConfigured ? (
                    <button type="button" className="nf-info-btn" onClick={() => setSettingsOpen(true)}>
                      <KeyRound size={16} />
                      Configure TMDB Key
                    </button>
                  ) : null}
                </div>
              </div>
            ) : gridLoading ? (
              <div className="nf-card-grid" aria-busy="true">
                {Array.from({ length: 12 }).map((_, i) => (
                  <div key={i} className="nf-tile-skeleton" />
                ))}
              </div>
            ) : gridMovies.length === 0 ? (
              <div className="nf-state-panel">
                <Search size={26} />
                <h3>Your search for &ldquo;{debouncedQuery}&rdquo; did not have any matches.</h3>
                <p>Try different keywords or browse movies and TV shows.</p>
              </div>
            ) : (
              <>
                <div className="nf-card-grid">
                  {gridMovies.map((movie) => {
                    const key = movieKey(movie);
                    return (
                      <MovieCard
                        key={key}
                        movie={movie}
                        saved={savedKeys.has(key)}
                        progress={progressMap[key]}
                        onSelect={handleSelectMovie}
                        onToggleSave={toggleWatchlist}
                      />
                    );
                  })}
                </div>
                {gridPage < gridTotalPages ? (
                  <div className="nf-load-more">
                    <button
                      type="button"
                      className="nf-ghost-btn"
                      disabled={gridLoadingMore}
                      onClick={() => loadGrid(gridPage + 1, true)}
                    >
                      {gridLoadingMore ? 'Loading more...' : 'Load more'}
                    </button>
                  </div>
                ) : null}
              </>
            )}
          </section>
        ) : tab === 'mylist' ? (
          <section className="nf-grid-page" aria-label="My List">
            <div className="nf-grid-header">
              <h1 className="nf-page-title">My List</h1>
              {watchlist.length > 0 ? (
                <span className="nf-count-label tabular">{watchlist.length} {watchlist.length === 1 ? 'title' : 'titles'}</span>
              ) : null}
            </div>

            {watchlist.length === 0 ? (
              <div className="nf-state-panel">
                <Bookmark size={28} />
                <h3>Your list is empty</h3>
                <p>Add movies and TV shows you want to watch later by clicking the + button on any title.</p>
                <button type="button" className="nf-play-btn" onClick={() => handleTabChange('home')}>
                  Browse Home
                </button>
              </div>
            ) : (
              <div className="nf-card-grid">
                {watchlist.map((movie) => {
                  const key = movieKey(movie);
                  return (
                    <MovieCard
                      key={key}
                      movie={movie}
                      saved={savedKeys.has(key)}
                      progress={progressMap[key]}
                      onSelect={handleSelectMovie}
                      onToggleSave={toggleWatchlist}
                    />
                  );
                })}
              </div>
            )}
          </section>
        ) : isGenreFiltered ? (
          <section className="nf-grid-page" aria-label={`${tab === 'tv' ? 'TV Shows' : 'Movies'} filtered by ${activeGenreLabel}`}>
            <div className="nf-subbar inline">
              <h1 className="nf-page-title">{tab === 'tv' ? 'TV Shows' : 'Movies'}</h1>
              <select
                aria-label="Filter by genre"
                className="nf-genre-select"
                value={selectedGenre}
                onChange={(e) => setSelectedGenre(e.target.value)}
              >
                {genreOptions.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </select>
            </div>

            {gridError ? (
              <div className="nf-state-panel" role="alert">
                <AlertCircle size={26} />
                <h3>Could not load {activeGenreLabel}</h3>
                <p>{gridError}</p>
                <button type="button" className="nf-play-btn" onClick={handleRetry}>
                  <RefreshCw size={16} />
                  Try again
                </button>
              </div>
            ) : gridLoading ? (
              <div className="nf-card-grid" aria-busy="true">
                {Array.from({ length: 12 }).map((_, i) => (
                  <div key={i} className="nf-tile-skeleton" />
                ))}
              </div>
            ) : (
              <>
                <div className="nf-card-grid">
                  {gridMovies.map((movie) => {
                    const key = movieKey(movie);
                    return (
                      <MovieCard
                        key={key}
                        movie={movie}
                        saved={savedKeys.has(key)}
                        progress={progressMap[key]}
                        onSelect={handleSelectMovie}
                        onToggleSave={toggleWatchlist}
                      />
                    );
                  })}
                </div>
                {gridPage < gridTotalPages ? (
                  <div className="nf-load-more">
                    <button
                      type="button"
                      className="nf-ghost-btn"
                      disabled={gridLoadingMore}
                      onClick={() => loadGrid(gridPage + 1, true)}
                    >
                      {gridLoadingMore ? 'Loading more...' : 'Load more'}
                    </button>
                  </div>
                ) : null}
              </>
            )}
          </section>
        ) : (
          <>
            {(tab === 'movies' || tab === 'tv') && !rowsLoading && !rowsError ? (
              <div className="nf-subbar overlay">
                <h1 className="nf-subbar-title">{tab === 'tv' ? 'TV Shows' : 'Movies'}</h1>
                <select
                  aria-label="Filter by genre"
                  className="nf-genre-select"
                  value={selectedGenre}
                  onChange={(e) => setSelectedGenre(e.target.value)}
                >
                  {genreOptions.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            {rowsLoading ? (
              <div className="nf-loading-shell" aria-busy="true" aria-label="Loading catalog">
                <div className="nf-hero-skeleton">
                  <div className="nf-hero-skeleton-inner">
                    <div className="nf-skel-bar kicker" />
                    <div className="nf-skel-bar title" />
                    <div className="nf-skel-bar meta" />
                    <div className="nf-skel-bar desc" />
                    <div className="nf-skel-actions">
                      <div className="nf-skel-btn" />
                      <div className="nf-skel-btn secondary" />
                    </div>
                  </div>
                </div>
                <div className="nf-rows-stack">
                  {Array.from({ length: 3 }).map((_, rIdx) => (
                    <div key={rIdx} className="nf-row">
                      <div className="nf-row-title-skeleton" />
                      <div className="nf-row-track">
                        {Array.from({ length: 7 }).map((__, cIdx) => (
                          <div key={cIdx} className="nf-tile-skeleton" />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : rowsError ? (
              <section className="nf-grid-page">
                <div className="nf-state-panel" role="alert">
                  <AlertCircle size={28} />
                  <h3>Unable to load catalog</h3>
                  <p>{rowsError}</p>
                  <div className="nf-state-actions">
                    <button type="button" className="nf-play-btn" onClick={handleRetry}>
                      <RefreshCw size={16} />
                      Try again
                    </button>
                    {!providerStatus?.tmdbConfigured ? (
                      <button type="button" className="nf-info-btn" onClick={() => setSettingsOpen(true)}>
                        <KeyRound size={16} />
                        Configure TMDB Key
                      </button>
                    ) : null}
                  </div>
                </div>
              </section>
            ) : (
              <>
                {showHero && heroMovie ? (
                  <section
                    className="nf-hero"
                    aria-label="Featured title"
                    onMouseEnter={() => setHeroPaused(true)}
                    onMouseLeave={() => setHeroPaused(false)}
                    onFocusCapture={() => setHeroPaused(true)}
                    onBlurCapture={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        setHeroPaused(false);
                      }
                    }}
                  >
                    <div className="nf-hero-slides" aria-hidden="true">
                      {heroCandidates.map((cand, idx) => {
                        const imgSrc = cand.backdropUrl || cand.posterUrl;
                        if (!imgSrc) return null;
                        const isActive = idx === heroIndex;
                        return (
                          <img
                            key={movieKey(cand)}
                            src={imgSrc}
                            alt=""
                            loading={idx === 0 || isActive ? 'eager' : 'lazy'}
                            decoding="async"
                            className={`nf-hero-img${isActive ? ' is-active' : ''}`}
                          />
                        );
                      })}
                    </div>
                    <div className="nf-hero-scrim-left" />
                    <div className="nf-hero-scrim-bottom" />

                    <div key={movieKey(heroMovie)} className="nf-hero-content">
                      <div className="nf-hero-kicker">
                        <span className="nf-k-mark">K</span>
                        <span>{heroMovie.mediaType === 'tv' ? 'SERIES' : 'FILM'}</span>
                      </div>

                      <h1 className="nf-hero-title">{heroMovie.title}</h1>

                      <div className="nf-hero-meta tabular">
                        {heroMovie.rating ? (
                          <span className="nf-hero-chip rating">
                            <Star size={13} fill="currentColor" />
                            {heroMovie.rating.toFixed(1)}
                          </span>
                        ) : null}
                        {heroMovie.year ? (
                          <span className="nf-hero-chip">{heroMovie.year}</span>
                        ) : null}
                        {formatRuntime(heroMovie.runtimeMinutes) ? (
                          <span className="nf-hero-chip">
                            <Clock size={12} />
                            {formatRuntime(heroMovie.runtimeMinutes)}
                          </span>
                        ) : null}
                        {heroMovie.genres.slice(0, 2).map((g) => (
                          <span key={g} className="nf-hero-genre">
                            {g}
                          </span>
                        ))}
                      </div>

                      <p className="nf-hero-summary">{heroMovie.summary}</p>

                      <div className="nf-hero-actions">
                        <button
                          type="button"
                          className="nf-play-btn"
                          onClick={() => openMovieModal(heroMovie, false)}
                        >
                          <Play size={19} fill="currentColor" />
                          Play
                        </button>
                        <button
                          type="button"
                          className="nf-info-btn"
                          onClick={() => openMovieModal(heroMovie, true)}
                        >
                          <Info size={19} />
                          More Info
                        </button>
                        <button
                          type="button"
                          className={`nf-hero-circle${savedKeys.has(movieKey(heroMovie)) ? ' saved' : ''}`}
                          aria-label={
                            savedKeys.has(movieKey(heroMovie))
                              ? `Remove ${heroMovie.title} from My List`
                              : `Add ${heroMovie.title} to My List`
                          }
                          aria-pressed={savedKeys.has(movieKey(heroMovie))}
                          title={savedKeys.has(movieKey(heroMovie)) ? 'In My List' : 'Add to My List'}
                          onClick={() => toggleWatchlist(heroMovie)}
                        >
                          {savedKeys.has(movieKey(heroMovie)) ? <Check size={20} /> : <Plus size={20} />}
                        </button>
                      </div>
                    </div>

                    <div className="nf-hero-right">
                      {heroCandidates.length > 1 ? (
                        <div className="nf-hero-dots" role="tablist" aria-label="Featured spotlight switcher">
                          {heroCandidates.map((cand, idx) => (
                            <button
                              key={movieKey(cand)}
                              type="button"
                              role="tab"
                              aria-selected={idx === heroIndex}
                              aria-label={`Spotlight ${idx + 1}: ${cand.title}`}
                              title={cand.title}
                              className="nf-hero-dot"
                              onClick={() => setHeroIndex(idx)}
                            >
                              <span className="nf-hero-dot-bar" />
                            </button>
                          ))}
                        </div>
                      ) : null}
                      <div className="nf-maturity-badge tabular">
                        HD {heroMovie.year ? `· ${heroMovie.year}` : ''}
                      </div>
                    </div>
                  </section>
                ) : null}

                <div className={`nf-rows-stack${showHero ? ' pulled' : ''}`}>
                  {tab === 'home' ? (
                    <ContinueWatchingRow
                      progressMap={progressMap}
                      onResume={handleSelectMovie}
                      onRemove={handleRemoveProgress}
                    />
                  ) : null}

                  {tab === 'home' && watchlist.length > 0 ? (
                    <CatalogRow
                      title="My List"
                      movies={watchlist}
                      savedKeys={savedKeys}
                      progressMap={progressMap}
                      onSelect={handleSelectMovie}
                      onToggleSave={toggleWatchlist}
                    />
                  ) : null}

                  {tab === 'home' ? (
                    <div id="top10-section" className="top10-group">
                      <Top10Row
                        type="movie"
                        savedKeys={savedKeys}
                        progressMap={progressMap}
                        reloadSignal={reloadTick}
                        onSelect={handleSelectMovie}
                        onToggleSave={toggleWatchlist}
                      />
                      <Top10Row
                        type="tv"
                        savedKeys={savedKeys}
                        progressMap={progressMap}
                        reloadSignal={reloadTick}
                        onSelect={handleSelectMovie}
                        onToggleSave={toggleWatchlist}
                      />
                    </div>
                  ) : null}

                  {tab === 'movies' ? (
                    <Top10Row
                      type="movie"
                      id="top10-movies"
                      savedKeys={savedKeys}
                      progressMap={progressMap}
                      reloadSignal={reloadTick}
                      onSelect={handleSelectMovie}
                      onToggleSave={toggleWatchlist}
                    />
                  ) : null}

                  {tab === 'tv' ? (
                    <Top10Row
                      type="tv"
                      id="top10-tv"
                      savedKeys={savedKeys}
                      progressMap={progressMap}
                      reloadSignal={reloadTick}
                      onSelect={handleSelectMovie}
                      onToggleSave={toggleWatchlist}
                    />
                  ) : null}

                  {tab === 'new' ? (
                    <div className="top10-group">
                      <Top10Row
                        type="movie"
                        savedKeys={savedKeys}
                        progressMap={progressMap}
                        reloadSignal={reloadTick}
                        onSelect={handleSelectMovie}
                        onToggleSave={toggleWatchlist}
                      />
                      <Top10Row
                        type="tv"
                        savedKeys={savedKeys}
                        progressMap={progressMap}
                        reloadSignal={reloadTick}
                        onSelect={handleSelectMovie}
                        onToggleSave={toggleWatchlist}
                      />
                    </div>
                  ) : null}

                  {rows.map((row) => (
                    <CatalogRow
                      key={row.id}
                      title={row.title}
                      movies={row.movies}
                      savedKeys={savedKeys}
                      progressMap={progressMap}
                      variant={row.variant}
                      onSelect={handleSelectMovie}
                      onToggleSave={toggleWatchlist}
                    />
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </main>

      <footer className="nf-footer">
        <div className="nf-footer-inner">
          <span className="nf-footer-brand">KINOVAULT</span>
          <span className="nf-footer-note">Powered by TMDB metadata</span>
        </div>
      </footer>

      {selectedMovie ? (
        <TheaterModal
          movie={selectedMovie}
          saved={savedKeys.has(movieKey(selectedMovie))}
          savedProgress={progressMap[movieKey(selectedMovie)]}
          focusDetails={modalFocusDetails}
          onClose={() => {
            setSelectedMovie(null);
            setModalFocusDetails(false);
          }}
          onToggleSave={toggleWatchlist}
          onProgressUpdate={handleProgressUpdate}
          onRecordOpen={handleRecordOpen}
          onSelectRelated={(related) => openMovieModal(related, false)}
        />
      ) : null}

      {settingsOpen ? (
        <ProviderSettingsModal
          status={providerStatus}
          onClose={() => setSettingsOpen(false)}
          onUpdated={(next) => {
            setProviderStatus(next);
            rowsCacheRef.current.clear();
            clearTop10Cache();
            setReloadTick((v) => v + 1);
          }}
        />
      ) : null}
    </div>
  );
}
