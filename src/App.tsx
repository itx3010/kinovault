import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, TouchEvent as ReactTouchEvent } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  History,
  Info,
  KeyRound,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shuffle,
  SlidersHorizontal,
  Star,
  Users,
  WifiOff,
  X
} from 'lucide-react';
import {
  clearTop10Cache,
  fetchProviderStatus,
  fetchTmdbDiscover,
  fetchTmdbTrending,
  searchTmdbCatalog
} from './api';
import { registerAndroidBackHandler } from './capacitor';
import { CatalogRow } from './components/CatalogRow';
import { ContinueWatchingRow } from './components/ContinueWatchingRow';
import { DownloadsView } from './components/DownloadsView';
import { LiveTvView } from './components/LiveTvView';
import { MovieCard } from './components/MovieCard';
import { ProfileAvatar } from './components/ProfileAvatar';
import { ProfilePicker } from './components/ProfilePicker';
import { Top10Row } from './components/Top10Row';
import { WebIntroSplash } from './components/WebIntroSplash';
import { deleteDownloadBlob, downloadUrlToBlob, putDownloadBlob } from './downloadsDb';
import { isWebsiteRuntime } from './runtime';
import {
  addRecentSearch,
  clearRecentLiveChannels,
  clearRecentSearches,
  createProfile,
  deleteProfile,
  downloadItemKey,
  loadActiveProfileId,
  loadDownloads,
  loadFavoriteLiveChannels,
  loadLiveProxyUrl,
  loadProfiles,
  loadProgressMap,
  loadRecentLiveChannels,
  loadRecentSearches,
  loadWatchlist,
  movieKey,
  recordRecentLiveChannel,
  recordWatchOpen,
  removeDownloadItem,
  removeProgressEntry,
  removeRecentSearch,
  saveActiveProfileId,
  saveFavoriteLiveChannels,
  saveProgressEntry,
  saveWatchlist,
  updateProfile,
  upsertDownloadItem
} from './storage';
import type {
  BrowseSort,
  CatalogTab,
  DownloadItem,
  LiveChannel,
  MediaType,
  MovieListResponse,
  MovieSummary,
  ProviderStatus,
  UserProfile,
  WatchProgress
} from './types';

const LazyTheaterModal = lazy(() => import('./components/TheaterModal'));
const LazyProviderSettingsModal = lazy(() => import('./components/ProviderSettingsModal'));
const LazyLiveChannelModal = lazy(() => import('./components/LiveChannelModal'));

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

const SORT_OPTIONS: { id: BrowseSort; label: string }[] = [
  { id: 'popular', label: 'Popular' },
  { id: 'newest', label: 'Newest' },
  { id: 'top_rated', label: 'Top Rated' }
];

const NAV_ITEMS: { id: CatalogTab; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'tv', label: 'TV Shows' },
  { id: 'movies', label: 'Movies' },
  { id: 'live', label: 'Live TV' },
  { id: 'new', label: 'New & Popular' },
  { id: 'mylist', label: 'My List' },
  { id: 'downloads', label: 'Downloads' }
];

interface ToastState {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

const HERO_ROTATE_MS = 8500;
const SEARCH_DEBOUNCE_MS = 300;
const TOAST_DURATION_MS = 3200;

function findGenreIdByName(name: string, mediaType: MediaType): string | null {
  const clean = name.trim().toLowerCase();
  if (!clean) return null;
  const options = mediaType === 'tv' ? TV_GENRE_OPTIONS : MOVIE_GENRE_OPTIONS;
  const exact = options.find((opt) => opt.id && opt.label.toLowerCase() === clean);
  if (exact) return exact.id;
  const partial = options.find(
    (opt) => opt.id && (opt.label.toLowerCase().includes(clean) || clean.includes(opt.label.toLowerCase()))
  );
  return partial ? partial.id : null;
}

function formatRuntime(minutes: number | null | undefined): string | null {
  if (!minutes || minutes <= 0) return null;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
}

function resolveDiscoverSort(sort: BrowseSort, mediaType: MediaType): string {
  if (sort === 'newest') {
    return mediaType === 'tv' ? 'first_air_date.desc' : 'primary_release_date.desc';
  }
  if (sort === 'top_rated') {
    return 'vote_average.desc';
  }
  return 'popularity.desc';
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

function ModalFallback() {
  return (
    <div className="modal-backdrop" role="status" aria-label="Loading view">
      <div className="modal-lazy-fallback">
        <Loader2 size={32} className="spin" />
      </div>
    </div>
  );
}

export function App() {
  const [tab, setTab] = useState<CatalogTab>('home');
  const [selectedGenre, setSelectedGenre] = useState('');
  const [browseSort, setBrowseSort] = useState<BrowseSort>('popular');
  const [scrolled, setScrolled] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [introDone, setIntroDone] = useState(() => !isWebsiteRuntime());
  const [shuffleSpinning, setShuffleSpinning] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
  const [recentActiveIndex, setRecentActiveIndex] = useState(-1);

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

  const [profiles, setProfiles] = useState<UserProfile[]>(() => loadProfiles());
  const [activeProfileId, setActiveProfileId] = useState<string>(() => loadActiveProfileId());
  const [profileGateOpen, setProfileGateOpen] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('kinovault:profile_picked') !== '1';
    } catch {
      return false;
    }
  });
  const [profileGateManage, setProfileGateManage] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  const [watchlist, setWatchlist] = useState<MovieSummary[]>(() => loadWatchlist());
  const [downloads, setDownloads] = useState<DownloadItem[]>(() => loadDownloads());
  const [favoriteLiveIds, setFavoriteLiveIds] = useState<string[]>(() => loadFavoriteLiveChannels());
  const [recentLiveChannels, setRecentLiveChannels] = useState<LiveChannel[]>(() => loadRecentLiveChannels());
  const [liveProxyUrl, setLiveProxyUrl] = useState<string>(() => loadLiveProxyUrl());
  const [activeLiveChannel, setActiveLiveChannel] = useState<LiveChannel | null>(null);
  const [activeLiveList, setActiveLiveList] = useState<LiveChannel[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, WatchProgress>>(() => loadProgressMap());
  const [selectedMovie, setSelectedMovie] = useState<MovieSummary | null>(null);
  const [modalFocusDetails, setModalFocusDetails] = useState(false);
  const [heroPaused, setHeroPaused] = useState(false);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const searchWrapRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const heroRef = useRef<HTMLElement | null>(null);
  const heroTouchStartXRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const rowsCacheRef = useRef<Map<CatalogTab, LoadedRow[]>>(new Map());

  const showToast = useCallback((message: string, actionLabel?: string, onAction?: () => void) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ id: Date.now(), message, actionLabel, onAction });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, TOAST_DURATION_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const filteredRecentSearches = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    if (!q) return recentSearches;
    return recentSearches.filter((item) => item.toLowerCase().includes(q) && item.toLowerCase() !== q);
  }, [recentSearches, searchInput]);

  const showRecentDropdown = searchFocused && searchOpen && filteredRecentSearches.length > 0;

  useEffect(() => {
    setRecentActiveIndex(-1);
  }, [searchInput, showRecentDropdown]);

  const commitRecentSearch = useCallback((query: string) => {
    const clean = query.trim();
    if (clean.length < 2) return;
    setRecentSearches(addRecentSearch(clean));
  }, []);

  const openMovieModal = useCallback(
    (movie: MovieSummary, focusDetails = false) => {
      if (debouncedQuery) {
        commitRecentSearch(debouncedQuery);
      }
      setSearchFocused(false);
      setModalFocusDetails(focusDetails);
      setSelectedMovie(movie);
    },
    [debouncedQuery, commitRecentSearch]
  );

  const handleSelectMovie = useCallback(
    (movie: MovieSummary) => {
      openMovieModal(movie, false);
    },
    [openMovieModal]
  );

  const handleMoreInfoMovie = useCallback(
    (movie: MovieSummary) => {
      openMovieModal(movie, true);
    },
    [openMovieModal]
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'dark');
  }, []);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'kinovault:my_list' || e.key === 'kinovault:watchlist') {
        setWatchlist(loadWatchlist());
      } else if (e.key === 'kinovault:progress') {
        setProgressMap(loadProgressMap());
      } else if (e.key === 'kinovault:recent_searches') {
        setRecentSearches(loadRecentSearches());
      } else if (e.key === 'kinovault:live_favorites') {
        setFavoriteLiveIds(loadFavoriteLiveChannels());
      } else if (e.key === 'kinovault:live_proxy_url') {
        setLiveProxyUrl(loadLiveProxyUrl());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    const locked = Boolean(selectedMovie) || Boolean(activeLiveChannel) || settingsOpen;
    if (!locked) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [selectedMovie, activeLiveChannel, settingsOpen]);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 18);
      setShowBackToTop(y > 520);
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      const pct = docHeight > 0 ? Math.max(0, Math.min(1, y / docHeight)) : 0;
      headerRef.current?.style.setProperty('--scroll-pct', pct.toFixed(4));
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!searchFocused) return;
    const onPointerDown = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
        if (!searchInput.trim()) setSearchOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [searchFocused, searchInput]);

  useEffect(() => {
    const controller = new AbortController();
    fetchProviderStatus(controller.signal)
      .then((status) => setProviderStatus(status))
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (selectedMovie || activeLiveChannel || settingsOpen || tab === 'live') return;
      const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
      if (e.key === '/' && (!activeTag || !['INPUT', 'TEXTAREA', 'SELECT'].includes(activeTag))) {
        e.preventDefault();
        setSearchOpen(true);
        setSearchFocused(true);
        requestAnimationFrame(() => searchInputRef.current?.focus());
      } else if (e.key === 'Escape' && searchOpen && !searchInput) {
        setSearchFocused(false);
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedMovie, activeLiveChannel, settingsOpen, searchOpen, searchInput, tab]);

  useEffect(() => {
    return registerAndroidBackHandler(() => {
      if (settingsOpen) {
        setSettingsOpen(false);
        return true;
      }
      if (activeLiveChannel) {
        setActiveLiveChannel(null);
        return true;
      }
      if (selectedMovie) {
        setSelectedMovie(null);
        setModalFocusDetails(false);
        return true;
      }
      if (searchOpen || searchInput || debouncedQuery) {
        setSearchInput('');
        setDebouncedQuery('');
        setSearchFocused(false);
        setSearchOpen(false);
        return true;
      }
      if (selectedGenre || browseSort !== 'popular') {
        setSelectedGenre('');
        setBrowseSort('popular');
        return true;
      }
      if (tab !== 'home') {
        setTab('home');
        return true;
      }
      return false;
    });
  }, [settingsOpen, activeLiveChannel, selectedMovie, searchOpen, searchInput, debouncedQuery, selectedGenre, browseSort, tab]);

  const isSearching = Boolean(debouncedQuery);
  const isBrowseFiltered =
    !isSearching && (tab === 'movies' || tab === 'tv') && (Boolean(selectedGenre) || browseSort !== 'popular');

  useEffect(() => {
    if (isSearching || isBrowseFiltered || tab === 'mylist' || tab === 'live') return;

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
  }, [tab, isSearching, isBrowseFiltered, reloadTick]);

  const loadGrid = useCallback(
    async (targetPage: number, append: boolean, signal?: AbortSignal) => {
      if (!isSearching && !isBrowseFiltered) return;

      if (append) setGridLoadingMore(true);
      else setGridLoading(true);
      setGridError(null);

      try {
        const mediaType: MediaType = tab === 'tv' ? 'tv' : 'movie';
        const data = isSearching
          ? await searchTmdbCatalog(debouncedQuery, targetPage, signal)
          : await fetchTmdbDiscover(
              {
                type: mediaType,
                genre: selectedGenre || undefined,
                sort: resolveDiscoverSort(browseSort, mediaType),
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
    [isSearching, isBrowseFiltered, debouncedQuery, tab, selectedGenre, browseSort]
  );

  useEffect(() => {
    if (!isSearching && !isBrowseFiltered) return;
    const controller = new AbortController();
    loadGrid(1, false, controller.signal);
    return () => controller.abort();
  }, [isSearching, isBrowseFiltered, loadGrid, reloadTick]);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || profiles[0],
    [profiles, activeProfileId]
  );

  const reloadProfileData = useCallback(() => {
    setWatchlist(loadWatchlist());
    setProgressMap(loadProgressMap());
    setRecentSearches(loadRecentSearches());
    setFavoriteLiveIds(loadFavoriteLiveChannels());
    setRecentLiveChannels(loadRecentLiveChannels());
    setDownloads(loadDownloads());
  }, []);

  const handleSelectProfile = useCallback(
    (profile: UserProfile) => {
      saveActiveProfileId(profile.id);
      setActiveProfileId(profile.id);
      setProfileGateOpen(false);
      setProfileGateManage(false);
      setProfileMenuOpen(false);
      try {
        sessionStorage.setItem('kinovault:profile_picked', '1');
      } catch {
        undefined;
      }
      reloadProfileData();
      showToast(`Watching as ${profile.name}`);
    },
    [reloadProfileData, showToast]
  );

  const handleCreateProfile = useCallback(
    (input: { name: string; avatarId: string; color: string; isKids: boolean }) => {
      const next = createProfile(input);
      setProfiles(next);
      showToast(`Created profile "${input.name}"`);
    },
    [showToast]
  );

  const handleUpdateProfile = useCallback(
    (id: string, patch: { name: string; avatarId: string; color: string; isKids: boolean }) => {
      const next = updateProfile(id, patch);
      setProfiles(next);
      showToast(`Updated profile "${patch.name}"`);
    },
    [showToast]
  );

  const handleDeleteProfile = useCallback(
    (id: string) => {
      const next = deleteProfile(id);
      setProfiles(next);
      const nextActive = loadActiveProfileId();
      setActiveProfileId(nextActive);
      reloadProfileData();
      showToast('Profile deleted');
    },
    [reloadProfileData, showToast]
  );

  useEffect(() => {
    if (!profileMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [profileMenuOpen]);

  const downloadKeys = useMemo(() => new Set(downloads.map((d) => d.key)), [downloads]);

  const handleDownloadUrl = useCallback(
    async ({
      title,
      url,
      existingItem
    }: {
      title: string;
      url: string;
      existingItem?: DownloadItem;
    }) => {
      const now = Date.now();
      const baseMovie: MovieSummary = existingItem?.movie || {
        id: `dl-${now.toString(36)}`,
        source: 'tmdb',
        mediaType: 'movie',
        playable: true,
        playbackType: 'external',
        title,
        year: null,
        director: '',
        genres: ['Downloaded'],
        summary: 'Saved for offline playback in 101.',
        posterUrl: null,
        rating: null,
        runtimeMinutes: null
      };
      const key = existingItem?.key || downloadItemKey(baseMovie);
      const pending: DownloadItem = {
        key,
        movie: baseMovie,
        season: existingItem?.season,
        episode: existingItem?.episode,
        episodeName: existingItem?.episodeName,
        status: 'downloading',
        progress: 4,
        sizeBytes: 0,
        sourceUrl: url,
        hasLocalBlob: false,
        createdAt: existingItem?.createdAt || now,
        updatedAt: now
      };
      setDownloads(upsertDownloadItem(pending));

      try {
        const result = await downloadUrlToBlob(url, (percent, loaded) => {
          setDownloads((prev) =>
            prev.map((item) =>
              item.key === key ? { ...item, status: 'downloading', progress: percent, sizeBytes: loaded } : item
            )
          );
        });
        await putDownloadBlob(key, result.blob);
        const ready: DownloadItem = {
          ...pending,
          status: 'ready',
          progress: 100,
          sizeBytes: result.sizeBytes,
          mimeType: result.mimeType,
          hasLocalBlob: true,
          updatedAt: Date.now(),
          errorMessage: null
        };
        setDownloads(upsertDownloadItem(ready));
        showToast(`Downloaded "${baseMovie.title}" for offline playback`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Download failed';
        const failed: DownloadItem = {
          ...pending,
          status: 'error',
          progress: 0,
          hasLocalBlob: false,
          updatedAt: Date.now(),
          errorMessage: msg
        };
        setDownloads(upsertDownloadItem(failed));
        throw err;
      }
    },
    [showToast]
  );

  const handleImportLocalFile = useCallback(
    async (file: File, existingItem?: DownloadItem) => {
      const now = Date.now();
      const cleanName = file.name.replace(/\.[^.]+$/, '') || 'Offline Video';
      const baseMovie: MovieSummary = existingItem?.movie || {
        id: `local-${now.toString(36)}`,
        source: 'tmdb',
        mediaType: 'movie',
        playable: true,
        playbackType: 'external',
        title: cleanName,
        year: null,
        director: '',
        genres: ['Offline'],
        summary: 'Imported local video stored offline in 101.',
        posterUrl: null,
        rating: null,
        runtimeMinutes: null
      };
      const key = existingItem?.key || downloadItemKey(baseMovie);
      await putDownloadBlob(key, file);
      const ready: DownloadItem = {
        key,
        movie: baseMovie,
        season: existingItem?.season,
        episode: existingItem?.episode,
        episodeName: existingItem?.episodeName,
        status: 'ready',
        progress: 100,
        sizeBytes: file.size,
        mimeType: file.type || 'video/mp4',
        sourceUrl: null,
        hasLocalBlob: true,
        createdAt: existingItem?.createdAt || now,
        updatedAt: Date.now(),
        errorMessage: null
      };
      setDownloads(upsertDownloadItem(ready));
      showToast(`"${baseMovie.title}" ready for offline playback`, 'Open Downloads', () => {
        setTab('downloads');
        setSearchInput('');
        setDebouncedQuery('');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    },
    [showToast]
  );

  const handleQueueDownload = useCallback(
    (input: {
      movie: MovieSummary;
      season?: number;
      episode?: number;
      episodeName?: string | null;
      streamUrl?: string | null;
    }) => {
      const key = downloadItemKey(input.movie, input.season, input.episode);
      const now = Date.now();
      const item: DownloadItem = {
        key,
        movie: input.movie,
        season: input.season,
        episode: input.episode,
        episodeName: input.episodeName || null,
        status: 'saved',
        progress: 0,
        sizeBytes: 0,
        sourceUrl: input.streamUrl || null,
        hasLocalBlob: false,
        createdAt: now,
        updatedAt: now
      };

      const openDownloads = () => {
        setSelectedMovie(null);
        setModalFocusDetails(false);
        setTab('downloads');
        setSearchInput('');
        setDebouncedQuery('');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      };

      if (input.streamUrl && /^https?:\/\//i.test(input.streamUrl)) {
        void handleDownloadUrl({
          title: input.movie.title,
          url: input.streamUrl,
          existingItem: item
        }).catch(() => {
          setDownloads(upsertDownloadItem(item));
          showToast(`Saved "${input.movie.title}" to Downloads`, 'View', openDownloads);
        });
        return;
      }

      setDownloads(upsertDownloadItem(item));
      const label =
        input.movie.mediaType === 'tv' && input.season && input.episode
          ? `${input.movie.title} S${input.season}:E${input.episode}`
          : input.movie.title;
      showToast(`Added "${label}" to Downloads`, 'View', openDownloads);
    },
    [handleDownloadUrl, showToast]
  );

  const handleRemoveDownload = useCallback(
    async (key: string) => {
      await deleteDownloadBlob(key);
      setDownloads(removeDownloadItem(key));
      showToast('Removed from Downloads');
    },
    [showToast]
  );

  const savedKeys = useMemo(() => new Set(watchlist.map(movieKey)), [watchlist]);
  const favoriteLiveSet = useMemo(() => new Set(favoriteLiveIds), [favoriteLiveIds]);

  const toggleFavoriteLiveChannel = useCallback(
    (channel: LiveChannel) => {
      let removed = false;
      setFavoriteLiveIds((prev) => {
        const exists = prev.includes(channel.id);
        removed = exists;
        const next = exists ? prev.filter((id) => id !== channel.id) : [channel.id, ...prev];
        saveFavoriteLiveChannels(next);
        return next;
      });
      showToast(
        removed
          ? `Removed "${channel.name}" from Live favorites`
          : `Added "${channel.name}" to Live favorites`
      );
    },
    [showToast]
  );

  const handleSelectLiveChannel = useCallback((channel: LiveChannel, list: LiveChannel[]) => {
    setActiveLiveList(list);
    setActiveLiveChannel(channel);
    setRecentLiveChannels(recordRecentLiveChannel(channel));
  }, []);

  const handleJumpLiveChannel = useCallback((channel: LiveChannel) => {
    setActiveLiveChannel(channel);
    setRecentLiveChannels(recordRecentLiveChannel(channel));
  }, []);

  const handleClearRecentLive = useCallback(() => {
    clearRecentLiveChannels();
    setRecentLiveChannels([]);
  }, []);

  const activeLiveIndex = useMemo(() => {
    if (!activeLiveChannel) return -1;
    return activeLiveList.findIndex((item) => item.id === activeLiveChannel.id);
  }, [activeLiveChannel, activeLiveList]);

  const toggleWatchlist = useCallback(
    (movie: MovieSummary) => {
      let removed = false;
      setWatchlist((prev) => {
        const key = movieKey(movie);
        const exists = prev.some((item) => movieKey(item) === key);
        removed = exists;
        const next = exists ? prev.filter((item) => movieKey(item) !== key) : [movie, ...prev];
        saveWatchlist(next);
        return next;
      });

      if (removed) {
        showToast(`Removed "${movie.title}" from My List`, 'Undo', () => {
          setWatchlist((prev) => {
            const key = movieKey(movie);
            if (prev.some((item) => movieKey(item) === key)) return prev;
            const restored = [movie, ...prev];
            saveWatchlist(restored);
            return restored;
          });
          setToast(null);
        });
      } else {
        showToast(`Added "${movie.title}" to My List`, 'View List', () => {
          setTab('mylist');
          setSelectedGenre('');
          setBrowseSort('popular');
          setSearchInput('');
          setDebouncedQuery('');
          setSearchFocused(false);
          setSearchOpen(false);
          setToast(null);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        });
      }
    },
    [showToast]
  );

  const handleProgressUpdate = useCallback((movie: MovieSummary, currentTime: number, duration: number) => {
    setProgressMap(saveProgressEntry(movie, currentTime, duration));
  }, []);

  const handleRecordOpen = useCallback((movie: MovieSummary, options?: { season?: number; episode?: number }) => {
    setProgressMap(recordWatchOpen(movie, options));
  }, []);

  const handleRemoveProgress = useCallback(
    (key: string) => {
      const removedEntry = progressMap[key];
      setProgressMap(removeProgressEntry(key));
      if (removedEntry?.movie?.title) {
        showToast(`Removed "${removedEntry.movie.title}" from Continue Watching`);
      }
    },
    [progressMap, showToast]
  );

  const handleSurpriseMe = useCallback(() => {
    const seen = new Set<string>();
    const pool: MovieSummary[] = [];
    for (const row of rows) {
      for (const item of row.movies) {
        const k = movieKey(item);
        if (!seen.has(k)) {
          seen.add(k);
          pool.push(item);
        }
      }
    }
    if (pool.length === 0) {
      for (const item of [...gridMovies, ...watchlist]) {
        const k = movieKey(item);
        if (!seen.has(k)) {
          seen.add(k);
          pool.push(item);
        }
      }
    }
    if (pool.length === 0) return;

    const picked = pool[Math.floor(Math.random() * pool.length)];
    setShuffleSpinning(true);
    window.setTimeout(() => setShuffleSpinning(false), 420);
    openMovieModal(picked, false);
    showToast(`Surprise pick: ${picked.title}`);
  }, [rows, gridMovies, watchlist, openMovieModal, showToast]);

  const handleJumpGenre = useCallback((genreName: string, mediaType: MediaType) => {
    const genreId = findGenreIdByName(genreName, mediaType);
    if (!genreId) return;
    setTab(mediaType === 'tv' ? 'tv' : 'movies');
    setSelectedGenre(genreId);
    setBrowseSort('popular');
    setSearchInput('');
    setDebouncedQuery('');
    setSearchFocused(false);
    setSearchOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const heroCandidates = useMemo(() => {
    const primary = rows[0]?.movies || [];
    const withBackdrop = primary.filter((m) => Boolean(m.backdropUrl));
    return (withBackdrop.length > 0 ? withBackdrop : primary).slice(0, 5);
  }, [rows]);

  const heroMovie = heroCandidates[heroIndex] || heroCandidates[0] || null;

  const showHero =
    !isSearching &&
    !isBrowseFiltered &&
    tab !== 'mylist' &&
    tab !== 'live' &&
    tab !== 'downloads' &&
    !rowsLoading &&
    !rowsError &&
    Boolean(heroMovie);
  const solidHeader =
    scrolled || isSearching || isBrowseFiltered || tab === 'mylist' || tab === 'live' || tab === 'downloads' || !showHero;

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
  const activeGenreLabel = genreOptions.find((g) => g.id === selectedGenre)?.label || 'All Genres';
  const activeSortLabel = SORT_OPTIONS.find((s) => s.id === browseSort)?.label || 'Popular';
  const missingTmdbKey = providerStatus !== null && !providerStatus.tmdbConfigured;

  const handleTabChange = (nextTab: CatalogTab) => {
    setTab(nextTab);
    setSelectedGenre('');
    setBrowseSort('popular');
    setSearchInput('');
    setDebouncedQuery('');
    setSearchFocused(false);
    setSearchOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openSearch = () => {
    setSearchOpen(true);
    setSearchFocused(true);
    requestAnimationFrame(() => searchInputRef.current?.focus());
  };

  const clearSearch = () => {
    setSearchInput('');
    setDebouncedQuery('');
    setRecentActiveIndex(-1);
    searchInputRef.current?.focus();
  };

  const applyRecentSearch = (query: string) => {
    setSearchInput(query);
    setDebouncedQuery(query);
    commitRecentSearch(query);
    setSearchFocused(false);
    setRecentActiveIndex(-1);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      if (filteredRecentSearches.length > 0) {
        e.preventDefault();
        setSearchFocused(true);
        setRecentActiveIndex((prev) => (prev + 1) % filteredRecentSearches.length);
      }
    } else if (e.key === 'ArrowUp') {
      if (filteredRecentSearches.length > 0) {
        e.preventDefault();
        setSearchFocused(true);
        setRecentActiveIndex((prev) => (prev <= 0 ? filteredRecentSearches.length - 1 : prev - 1));
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (recentActiveIndex >= 0 && filteredRecentSearches[recentActiveIndex]) {
        applyRecentSearch(filteredRecentSearches[recentActiveIndex]);
      } else {
        const clean = searchInput.trim();
        if (clean) {
          setDebouncedQuery(clean);
          commitRecentSearch(clean);
          setSearchFocused(false);
        }
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (showRecentDropdown) {
        setSearchFocused(false);
        setRecentActiveIndex(-1);
      } else if (searchInput) {
        setSearchInput('');
        setDebouncedQuery('');
      } else {
        setSearchFocused(false);
        setSearchOpen(false);
        searchInputRef.current?.blur();
      }
    }
  };

  const handleRetry = () => {
    rowsCacheRef.current.clear();
    clearTop10Cache();
    setReloadTick((v) => v + 1);
  };

  const handleJumpTop10 = () => {
    const needsHome =
      tab !== 'home' || Boolean(searchInput) || Boolean(debouncedQuery) || Boolean(selectedGenre) || browseSort !== 'popular';
    if (needsHome) {
      setTab('home');
      setSelectedGenre('');
      setBrowseSort('popular');
      setSearchInput('');
      setDebouncedQuery('');
      setSearchFocused(false);
      setSearchOpen(false);
    }
    window.setTimeout(() => {
      document.getElementById('top10-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, needsHome ? 120 : 0);
  };

  const renderBrowseToolbar = (inline: boolean) => (
    <div className={`nf-browse-toolbar${inline ? ' inline' : ''}`}>
      <div className="nf-browse-toolbar-top">
        <div className="nf-browse-heading">
          <h1 className="nf-page-title">{tab === 'tv' ? 'TV Shows' : 'Movies'}</h1>
          {isBrowseFiltered ? (
            <span className="nf-browse-active-summary">
              {activeGenreLabel} · {activeSortLabel}
            </span>
          ) : null}
        </div>

        <div className="nf-sort-group" role="group" aria-label="Sort titles">
          {SORT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`nf-sort-pill${browseSort === opt.id ? ' active' : ''}`}
              aria-pressed={browseSort === opt.id}
              onClick={() => setBrowseSort(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="nf-genre-chips" role="group" aria-label="Filter by genre">
        {genreOptions.map((g) => {
          const active = selectedGenre === g.id;
          return (
            <button
              key={g.id || 'all'}
              type="button"
              className={`nf-genre-chip${active ? ' active' : ''}`}
              aria-pressed={active}
              onClick={() => setSelectedGenre(g.id)}
            >
              {g.label}
            </button>
          );
        })}
      </div>
    </div>
  );

  const renderMissingKeySetupCard = (fallbackError: string) => (
    <div className="nf-setup-card" role="region" aria-label="TMDB API setup guide">
      <div className="nf-setup-icon" aria-hidden="true">
        <KeyRound size={26} />
      </div>
      <h2>Connect TMDB to start browsing</h2>
      <p>
        101 uses The Movie Database (TMDB) for posters, ratings, Top 10 charts, and TV episode guides. Add a free
        API key in three quick steps:
      </p>
      <ol className="nf-setup-steps">
        <li>
          <span className="nf-setup-step-num tabular">1</span>
          <span>
            Create or sign in to a free TMDB account and copy your API key from{' '}
            <code>themoviedb.org/settings/api</code>.
          </span>
        </li>
        <li>
          <span className="nf-setup-step-num tabular">2</span>
          <span>Open Settings and paste your v3 API key or v4 Read Access Token.</span>
        </li>
        <li>
          <span className="nf-setup-step-num tabular">3</span>
          <span>Save to immediately unlock Home rows, Top 10, live search, and episode guides.</span>
        </li>
      </ol>
      {fallbackError ? <p className="nf-setup-error-note">{fallbackError}</p> : null}
      <div className="nf-state-actions">
        <button type="button" className="nf-play-btn" onClick={() => setSettingsOpen(true)}>
          <KeyRound size={16} />
          Open Settings
        </button>
        <button type="button" className="nf-info-btn" onClick={handleRetry}>
          <RefreshCw size={16} />
          Try again
        </button>
      </div>
    </div>
  );

  const handleHeroStep = useCallback(
    (delta: -1 | 1) => {
      if (heroCandidates.length <= 1) return;
      setHeroIndex((prev) => (prev + delta + heroCandidates.length) % heroCandidates.length);
    },
    [heroCandidates.length]
  );

  const handleHeroPointerMove = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (e.pointerType !== 'mouse') return;
    const el = heroRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    el.style.setProperty('--hero-px', `${(-nx * 18).toFixed(1)}px`);
    el.style.setProperty('--hero-py', `${(-ny * 12).toFixed(1)}px`);
  }, []);

  const handleHeroPointerLeave = useCallback(() => {
    const el = heroRef.current;
    if (!el) return;
    el.style.setProperty('--hero-px', '0px');
    el.style.setProperty('--hero-py', '0px');
  }, []);

  const handleHeroTouchStart = useCallback((e: ReactTouchEvent<HTMLElement>) => {
    heroTouchStartXRef.current = e.touches[0]?.clientX ?? null;
  }, []);

  const handleHeroTouchEnd = useCallback(
    (e: ReactTouchEvent<HTMLElement>) => {
      const startX = heroTouchStartXRef.current;
      heroTouchStartXRef.current = null;
      if (startX === null || heroCandidates.length <= 1) return;
      const endX = e.changedTouches[0]?.clientX;
      if (typeof endX !== 'number') return;
      const delta = endX - startX;
      if (Math.abs(delta) >= 48) {
        handleHeroStep(delta < 0 ? 1 : -1);
      }
    },
    [heroCandidates.length, handleHeroStep]
  );

  const hasSurprisePool = rows.length > 0 || gridMovies.length > 0 || watchlist.length > 0;

  return (
    <div className={`nf-app${introDone ? ' is-ready' : ' is-intro-active'}`}>
      <WebIntroSplash onComplete={() => setIntroDone(true)} />

      {introDone && profileGateOpen ? (
        <ProfilePicker
          profiles={profiles}
          activeProfileId={activeProfileId}
          initialManage={profileGateManage}
          canClose={profileGateManage}
          onSelectProfile={handleSelectProfile}
          onCreateProfile={handleCreateProfile}
          onUpdateProfile={handleUpdateProfile}
          onDeleteProfile={handleDeleteProfile}
          onClose={() => {
            setProfileGateOpen(false);
            setProfileGateManage(false);
          }}
        />
      ) : null}

      <header ref={headerRef} className={`nf-header${solidHeader ? ' solid' : ''}`}>
        <div className="nf-header-left">
          <button
            type="button"
            className="nf-logo"
            onClick={() => handleTabChange('home')}
            aria-label="101 Home"
          >
            101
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
                <span>{item.label}</span>
                {item.id === 'live' ? <span className="nf-nav-live-dot" aria-hidden="true" /> : null}
                {item.id === 'mylist' && watchlist.length > 0 ? (
                  <span key={watchlist.length} className="nf-nav-badge tabular" aria-label={`${watchlist.length} saved`}>
                    {watchlist.length}
                  </span>
                ) : null}
              </button>
            ))}
            <button type="button" className="nf-nav-link" onClick={handleJumpTop10}>
              Top 10
            </button>
          </nav>
        </div>

        <div className="nf-header-right">
          <div ref={searchWrapRef} className="nf-search-wrap">
            <div className={`nf-search${searchOpen || searchInput ? ' open' : ''}`}>
              <button
                type="button"
                className="nf-search-trigger"
                aria-label="Search titles"
                title="Search (/)"
                onClick={() => {
                  if (searchOpen && !searchInput) {
                    setSearchFocused(false);
                    setSearchOpen(false);
                  } else {
                    openSearch();
                  }
                }}
              >
                <Search size={19} />
              </button>
              <input
                ref={searchInputRef}
                type="text"
                role="combobox"
                aria-expanded={showRecentDropdown}
                aria-controls="nf-recent-searches-list"
                aria-activedescendant={
                  recentActiveIndex >= 0 ? `nf-recent-opt-${recentActiveIndex}` : undefined
                }
                aria-autocomplete="list"
                className="nf-search-input"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onFocus={() => {
                  setSearchOpen(true);
                  setSearchFocused(true);
                }}
                onKeyDown={handleSearchKeyDown}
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

            {showRecentDropdown ? (
              <div
                id="nf-recent-searches-list"
                className="nf-recent-dropdown"
                role="listbox"
                aria-label="Recent searches"
              >
                <div className="nf-recent-header">
                  <span>Recent searches</span>
                  <button
                    type="button"
                    className="nf-recent-clear-all"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setRecentSearches(clearRecentSearches())}
                  >
                    Clear all
                  </button>
                </div>
                {filteredRecentSearches.map((item, idx) => {
                  const active = idx === recentActiveIndex;
                  return (
                    <div
                      key={item}
                      id={`nf-recent-opt-${idx}`}
                      role="option"
                      aria-selected={active}
                      className={`nf-recent-item${active ? ' active' : ''}`}
                      onMouseEnter={() => setRecentActiveIndex(idx)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => applyRecentSearch(item)}
                    >
                      <span className="nf-recent-label">
                        <History size={14} />
                        <span>{item}</span>
                      </span>
                      <button
                        type="button"
                        className="nf-recent-remove"
                        aria-label={`Remove ${item} from recent searches`}
                        title="Remove"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setRecentSearches(removeRecentSearch(item));
                        }}
                      >
                        <X size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>

          <button
            type="button"
            className={`nf-header-icon-btn nf-shuffle-btn${shuffleSpinning ? ' is-spinning' : ''}`}
            aria-label="Surprise me with a random title"
            title="Surprise me"
            disabled={!hasSurprisePool}
            onClick={handleSurpriseMe}
          >
            <Shuffle size={17} />
          </button>

          <button
            type="button"
            className="nf-header-icon-btn"
            aria-label="Settings"
            title="Settings"
            onClick={() => setSettingsOpen(true)}
          >
            <SlidersHorizontal size={18} />
          </button>

          {activeProfile ? (
            <div ref={profileMenuRef} className="nf-profile-menu-wrap">
              <button
                type="button"
                className="nf-profile-trigger"
                aria-label={`Active profile: ${activeProfile.name}`}
                aria-expanded={profileMenuOpen}
                title={`Profile: ${activeProfile.name}`}
                onClick={() => setProfileMenuOpen((prev) => !prev)}
              >
                <ProfileAvatar
                  avatarId={activeProfile.avatarId}
                  color={activeProfile.color}
                  size="sm"
                  isKids={Boolean(activeProfile.isKids)}
                />
                {activeProfile.isKids ? <span className="nf-header-kids-pill">KIDS</span> : null}
                <ChevronDown size={14} className={profileMenuOpen ? 'is-open' : undefined} />
              </button>

              {profileMenuOpen ? (
                <div className="nf-profile-dropdown" role="menu" aria-label="Switch profile">
                  <div className="nf-profile-dropdown-list">
                    {profiles.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        role="menuitem"
                        className={`nf-profile-dropdown-item${p.id === activeProfile.id ? ' active' : ''}`}
                        onClick={() => handleSelectProfile(p)}
                      >
                        <ProfileAvatar avatarId={p.avatarId} color={p.color} size="xs" />
                        <span className="nf-profile-dropdown-name">{p.name}</span>
                        {p.isKids ? <span className="nf-profile-mini-kids">KIDS</span> : null}
                        {p.id === activeProfile.id ? <Check size={13} className="nf-profile-check" /> : null}
                      </button>
                    ))}
                  </div>
                  <div className="nf-profile-dropdown-sep" />
                  <button
                    type="button"
                    role="menuitem"
                    className="nf-profile-dropdown-action"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      handleTabChange('downloads');
                    }}
                  >
                    <Download size={14} />
                    <span>Downloads</span>
                    {downloads.length > 0 ? <span className="nf-profile-count tabular">{downloads.length}</span> : null}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="nf-profile-dropdown-action"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setProfileGateManage(true);
                      setProfileGateOpen(true);
                    }}
                  >
                    <Users size={14} />
                    <span>Manage Profiles</span>
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="nf-scroll-progress" aria-hidden="true" />
      </header>

      {isOffline ? (
        <div className="nf-offline-banner" role="status" aria-live="polite">
          <WifiOff size={15} />
          <span>You are offline. Saved My List and watch history remain available.</span>
        </div>
      ) : null}

      <main className="nf-main">
        {isSearching ? (
          <section className="nf-grid-page" aria-label="Search results">
            <div className="nf-grid-header">
              <div className="nf-grid-heading">
                <span className="nf-grid-kicker">Explore titles related to:</span>
                <h1 className="nf-page-title">{debouncedQuery}</h1>
              </div>
              <button
                type="button"
                className="nf-ghost-btn"
                onClick={() => {
                  setSearchInput('');
                  setDebouncedQuery('');
                  setSearchFocused(false);
                  setSearchOpen(false);
                }}
              >
                Clear search
              </button>
            </div>

            {gridError ? (
              missingTmdbKey ? (
                renderMissingKeySetupCard(gridError)
              ) : (
                <div className="nf-state-panel" role="alert">
                  <AlertCircle size={26} />
                  <h3>Could not load search results</h3>
                  <p>{gridError}</p>
                  <div className="nf-state-actions">
                    <button type="button" className="nf-play-btn" onClick={handleRetry}>
                      <RefreshCw size={16} />
                      Try again
                    </button>
                  </div>
                </div>
              )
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
                        onMoreInfo={handleMoreInfoMovie}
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
        ) : tab === 'downloads' ? (
          <DownloadsView
            downloads={downloads}
            profileName={activeProfile?.name || 'Main'}
            onBrowseHome={() => handleTabChange('home')}
            onOpenStream={(movie) => openMovieModal(movie, false)}
            onDownloadUrl={handleDownloadUrl}
            onImportLocalFile={handleImportLocalFile}
            onRemoveDownload={handleRemoveDownload}
          />
        ) : tab === 'live' ? (
          <LiveTvView
            favoriteIds={favoriteLiveSet}
            recentChannels={recentLiveChannels}
            activeChannelId={activeLiveChannel?.id || null}
            liveProxyUrl={liveProxyUrl}
            onOpenSettings={() => setSettingsOpen(true)}
            onClearRecent={handleClearRecentLive}
            onToggleFavorite={toggleFavoriteLiveChannel}
            onSelectChannel={handleSelectLiveChannel}
          />
        ) : tab === 'mylist' ? (
          <section className="nf-grid-page" aria-label="My List">
            <div className="nf-grid-header">
              <h1 className="nf-page-title">My List</h1>
              {watchlist.length > 0 ? (
                <span className="nf-count-label tabular">
                  {watchlist.length} {watchlist.length === 1 ? 'title' : 'titles'}
                </span>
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
                      onMoreInfo={handleMoreInfoMovie}
                      onToggleSave={toggleWatchlist}
                    />
                  );
                })}
              </div>
            )}
          </section>
        ) : isBrowseFiltered ? (
          <section
            className="nf-grid-page"
            aria-label={`${tab === 'tv' ? 'TV Shows' : 'Movies'} filtered by ${activeGenreLabel}`}
          >
            {renderBrowseToolbar(true)}

            {gridError ? (
              missingTmdbKey ? (
                renderMissingKeySetupCard(gridError)
              ) : (
                <div className="nf-state-panel" role="alert">
                  <AlertCircle size={26} />
                  <h3>Could not load {activeGenreLabel}</h3>
                  <p>{gridError}</p>
                  <button type="button" className="nf-play-btn" onClick={handleRetry}>
                    <RefreshCw size={16} />
                    Try again
                  </button>
                </div>
              )
            ) : gridLoading ? (
              <div className="nf-card-grid" aria-busy="true">
                {Array.from({ length: 12 }).map((_, i) => (
                  <div key={i} className="nf-tile-skeleton" />
                ))}
              </div>
            ) : gridMovies.length === 0 ? (
              <div className="nf-state-panel">
                <Search size={26} />
                <h3>No titles found for {activeGenreLabel}</h3>
                <p>Try switching the sort order or clearing your genre filter.</p>
                <button
                  type="button"
                  className="nf-ghost-btn"
                  onClick={() => {
                    setSelectedGenre('');
                    setBrowseSort('popular');
                  }}
                >
                  Reset filters
                </button>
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
                        onMoreInfo={handleMoreInfoMovie}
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
                {missingTmdbKey ? (
                  renderMissingKeySetupCard(rowsError)
                ) : (
                  <div className="nf-state-panel" role="alert">
                    <AlertCircle size={28} />
                    <h3>Unable to load catalog</h3>
                    <p>{rowsError}</p>
                    <div className="nf-state-actions">
                      <button type="button" className="nf-play-btn" onClick={handleRetry}>
                        <RefreshCw size={16} />
                        Try again
                      </button>
                      <button type="button" className="nf-info-btn" onClick={() => setSettingsOpen(true)}>
                        <KeyRound size={16} />
                        Settings
                      </button>
                    </div>
                  </div>
                )}
              </section>
            ) : (
              <>
                {showHero && heroMovie ? (
                  <section
                    ref={heroRef}
                    className={`nf-hero${heroPaused ? ' is-paused' : ''}`}
                    aria-label="Featured title"
                    onMouseEnter={() => setHeroPaused(true)}
                    onMouseLeave={() => {
                      setHeroPaused(false);
                      handleHeroPointerLeave();
                    }}
                    onPointerMove={handleHeroPointerMove}
                    onTouchStart={handleHeroTouchStart}
                    onTouchEnd={handleHeroTouchEnd}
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
                        {heroMovie.genres.slice(0, 2).map((g) => {
                          const heroMediaType: MediaType = heroMovie.mediaType === 'tv' ? 'tv' : 'movie';
                          const canJump = Boolean(findGenreIdByName(g, heroMediaType));
                          return canJump ? (
                            <button
                              key={g}
                              type="button"
                              className="nf-hero-genre-btn"
                              title={`Browse ${g} ${heroMediaType === 'tv' ? 'TV Shows' : 'Movies'}`}
                              onClick={() => handleJumpGenre(g, heroMediaType)}
                            >
                              {g}
                            </button>
                          ) : (
                            <span key={g} className="nf-hero-genre">
                              {g}
                            </span>
                          );
                        })}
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
                        <div className="nf-hero-controls">
                          <div className="nf-hero-arrows" aria-label="Switch spotlight title">
                            <button
                              type="button"
                              className="nf-hero-arrow"
                              aria-label="Previous featured title"
                              title="Previous spotlight"
                              onClick={() => handleHeroStep(-1)}
                            >
                              <ChevronLeft size={16} />
                            </button>
                            <button
                              type="button"
                              className="nf-hero-arrow"
                              aria-label="Next featured title"
                              title="Next spotlight"
                              onClick={() => handleHeroStep(1)}
                            >
                              <ChevronRight size={16} />
                            </button>
                          </div>

                          <div className="nf-hero-dots" role="tablist" aria-label="Featured spotlight switcher">
                            {heroCandidates.map((cand, idx) => {
                              const active = idx === heroIndex;
                              return (
                                <button
                                  key={movieKey(cand)}
                                  type="button"
                                  role="tab"
                                  aria-selected={active}
                                  aria-label={`Spotlight ${idx + 1}: ${cand.title}`}
                                  title={cand.title}
                                  className="nf-hero-dot"
                                  onClick={() => setHeroIndex(idx)}
                                >
                                  <span className="nf-hero-dot-bar">
                                    {active ? (
                                      <span
                                        key={heroIndex}
                                        className="nf-hero-dot-fill"
                                        style={{ animationDuration: `${HERO_ROTATE_MS}ms` }}
                                      />
                                    ) : null}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}
                      <div className="nf-maturity-badge tabular">
                        HD {heroMovie.year ? `· ${heroMovie.year}` : ''}
                      </div>
                    </div>
                  </section>
                ) : null}

                <div className={`nf-rows-stack${showHero ? ' pulled' : ''}`}>
                  {tab === 'movies' || tab === 'tv' ? renderBrowseToolbar(false) : null}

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
                      onMoreInfo={handleMoreInfoMovie}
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
                        onMoreInfo={handleMoreInfoMovie}
                        onToggleSave={toggleWatchlist}
                      />
                      <Top10Row
                        type="tv"
                        savedKeys={savedKeys}
                        progressMap={progressMap}
                        reloadSignal={reloadTick}
                        onSelect={handleSelectMovie}
                        onMoreInfo={handleMoreInfoMovie}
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
                      onMoreInfo={handleMoreInfoMovie}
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
                      onMoreInfo={handleMoreInfoMovie}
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
                        onMoreInfo={handleMoreInfoMovie}
                        onToggleSave={toggleWatchlist}
                      />
                      <Top10Row
                        type="tv"
                        savedKeys={savedKeys}
                        progressMap={progressMap}
                        reloadSignal={reloadTick}
                        onSelect={handleSelectMovie}
                        onMoreInfo={handleMoreInfoMovie}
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
                      onMoreInfo={handleMoreInfoMovie}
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
          <span className="nf-footer-brand">101</span>
          <span className="nf-footer-note">Powered by TMDB metadata</span>
        </div>
      </footer>

      {showBackToTop && !selectedMovie && !activeLiveChannel && !settingsOpen ? (
        <button
          type="button"
          className="nf-back-to-top"
          aria-label="Back to top"
          title="Back to top"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        >
          <ArrowUp size={18} />
        </button>
      ) : null}

      {toast ? (
        <div key={toast.id} className="nf-toast" role="status" aria-live="polite">
          <span className="nf-toast-text">{toast.message}</span>
          {toast.actionLabel && toast.onAction ? (
            <button type="button" className="nf-toast-action" onClick={toast.onAction}>
              {toast.actionLabel}
            </button>
          ) : null}
          <button
            type="button"
            className="nf-toast-close"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
          >
            <X size={14} />
          </button>
        </div>
      ) : null}

      {selectedMovie ? (
        <Suspense fallback={<ModalFallback />}>
          <LazyTheaterModal
            movie={selectedMovie}
            saved={savedKeys.has(movieKey(selectedMovie))}
            savedProgress={progressMap[movieKey(selectedMovie)]}
            focusDetails={modalFocusDetails}
            downloadKeys={downloadKeys}
            onQueueDownload={handleQueueDownload}
            onClose={() => {
              setSelectedMovie(null);
              setModalFocusDetails(false);
            }}
            onToggleSave={toggleWatchlist}
            onProgressUpdate={handleProgressUpdate}
            onRecordOpen={handleRecordOpen}
            onSelectRelated={(related) => openMovieModal(related, false)}
          />
        </Suspense>
      ) : null}

      {activeLiveChannel ? (
        <Suspense fallback={<ModalFallback />}>
          <LazyLiveChannelModal
            channel={activeLiveChannel}
            channelList={activeLiveList}
            favoriteIds={favoriteLiveSet}
            favorite={favoriteLiveSet.has(activeLiveChannel.id)}
            liveProxyUrl={liveProxyUrl}
            canPrev={activeLiveIndex > 0}
            canNext={activeLiveIndex >= 0 && activeLiveIndex < activeLiveList.length - 1}
            onPrev={() => {
              if (activeLiveIndex > 0) {
                handleJumpLiveChannel(activeLiveList[activeLiveIndex - 1]);
              }
            }}
            onNext={() => {
              if (activeLiveIndex >= 0 && activeLiveIndex < activeLiveList.length - 1) {
                handleJumpLiveChannel(activeLiveList[activeLiveIndex + 1]);
              }
            }}
            onSelectChannel={handleJumpLiveChannel}
            onOpenSettings={() => setSettingsOpen(true)}
            onToggleFavorite={toggleFavoriteLiveChannel}
            onClose={() => setActiveLiveChannel(null)}
          />
        </Suspense>
      ) : null}

      {settingsOpen ? (
        <Suspense fallback={<ModalFallback />}>
          <LazyProviderSettingsModal
            status={providerStatus}
            watchHistoryCount={Object.keys(progressMap).length}
            onClose={() => setSettingsOpen(false)}
            onWatchHistoryCleared={() => setProgressMap({})}
            onLiveProxyUpdated={(nextUrl) => {
              setLiveProxyUrl(nextUrl);
              showToast(nextUrl ? 'Live TV proxy enabled' : 'Live TV proxy cleared');
            }}
            onUpdated={(next) => {
              setProviderStatus(next);
              rowsCacheRef.current.clear();
              clearTop10Cache();
              setReloadTick((v) => v + 1);
            }}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
