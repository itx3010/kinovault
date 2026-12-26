import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent } from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Globe,
  LayoutGrid,
  List,
  Play,
  Radio,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Shuffle,
  SlidersHorizontal,
  Star,
  Tv,
  X
} from 'lucide-react';
import { clearLiveChannelsCache, fetchLiveChannels, isStaticMode } from '../api';
import type { LiveCategorySummary, LiveChannel, LiveCountrySummary } from '../types';
import { applyCardTilt, resetCardTilt, useHorizontalDragScroll } from './useInteractiveRow';

interface LiveTvViewProps {
  favoriteIds: Set<string>;
  recentChannels: LiveChannel[];
  activeChannelId?: string | null;
  liveProxyUrl: string;
  onOpenSettings: () => void;
  onClearRecent: () => void;
  onToggleFavorite: (channel: LiveChannel) => void;
  onSelectChannel: (channel: LiveChannel, channelList: LiveChannel[]) => void;
}

type LiveViewMode = 'grid' | 'guide';
type LiveSortMode = 'recommended' | 'az' | 'feeds' | 'quality';

const PAGE_SIZE = 48;
const SEARCH_DEBOUNCE_MS = 220;

const PLATFORM_SOURCE_ORDER = [
  'pluto-tv',
  'samsung-tv-plus',
  'plex',
  'free-tv',
  'roku',
  'tubi'
];
const PLATFORM_SOURCE_SET = new Set(PLATFORM_SOURCE_ORDER);

const QUALITY_WEIGHT: Record<string, number> = {
  '2160p': 6,
  '1440p': 5,
  '1080p': 4,
  '720p': 3,
  '576p': 2,
  '480p': 1,
  '360p': 0
};

function channelMonogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase() || 'TV';
}

function channelHue(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 360;
}

function qualityScore(quality: string | null): number {
  if (!quality) return -1;
  const clean = quality.trim().toLowerCase();
  if (clean in QUALITY_WEIGHT) return QUALITY_WEIGHT[clean];
  const match = clean.match(/(\d{3,4})p/);
  return match ? Math.min(6, Math.floor(Number(match[1]) / 360)) : -1;
}

function formatCategoryLabel(raw: string): string {
  return raw.replace(/-/g, ' ');
}

interface ChannelItemProps {
  channel: LiveChannel;
  favorite: boolean;
  nowPlaying: boolean;
  onSelect: (channel: LiveChannel) => void;
  onToggleFavorite: (channel: LiveChannel) => void;
  onFilterCategory: (categoryId: string) => void;
  onFilterCountry: (countryCode: string) => void;
}

const LiveChannelCard = memo(function LiveChannelCard({
  channel,
  favorite,
  nowPlaying,
  onSelect,
  onToggleFavorite,
  onFilterCategory,
  onFilterCountry
}: ChannelItemProps) {
  const [logoFailed, setLogoFailed] = useState(false);
  const primaryCategory = channel.categories.find((c) => !PLATFORM_SOURCE_SET.has(c)) || channel.categories[0] || 'general';
  const sourceTag = channel.categories.find((c) => PLATFORM_SOURCE_SET.has(c)) || null;
  const stageStyle = useMemo(
    () => ({ '--live-hue': `${channelHue(channel.id)}` }) as CSSProperties,
    [channel.id]
  );

  const handleCountryClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    onFilterCountry(channel.country);
  };

  const handleCategoryClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    onFilterCategory(primaryCategory);
  };

  return (
    <article className={`live-card${nowPlaying ? ' is-playing' : ''}`}>
      <div
        className="live-card-body nf-tilt-card"
        role="button"
        tabIndex={0}
        aria-label={`Watch ${channel.name} live (${channel.countryName})`}
        onClick={() => onSelect(channel)}
        onPointerMove={(e) => applyCardTilt(e, 3.8)}
        onPointerLeave={resetCardTilt}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(channel);
          }
        }}
      >
        <div className="live-card-stage" style={stageStyle}>
          <div className="nf-tile-sheen" aria-hidden="true" />
          <div className="live-card-top">
            <span className={`live-card-status${nowPlaying ? ' is-playing' : ''}`}>
              {nowPlaying ? (
                <>
                  <span className="live-eq" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  ON AIR
                </>
              ) : (
                <>
                  <span className="live-signal-dot" aria-hidden="true" />
                  {sourceTag ? formatCategoryLabel(sourceTag) : 'LIVE'}
                </>
              )}
            </span>

            <div className="live-card-top-right">
              {channel.quality ? (
                <span className="live-card-chip tabular">{channel.quality}</span>
              ) : null}
              <button
                type="button"
                className={`live-fav-btn${favorite ? ' active' : ''}`}
                aria-label={favorite ? `Remove ${channel.name} from favorites` : `Favorite ${channel.name}`}
                aria-pressed={favorite}
                title={favorite ? 'Remove favorite' : 'Favorite channel'}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFavorite(channel);
                }}
              >
                <Star size={14} fill={favorite ? 'currentColor' : 'none'} />
              </button>
            </div>
          </div>

          <div className="live-card-logo-box">
            {channel.logoUrl && !logoFailed ? (
              <img
                src={channel.logoUrl}
                alt=""
                loading="lazy"
                decoding="async"
                className="live-card-logo"
                onError={() => setLogoFailed(true)}
              />
            ) : (
              <span className="live-card-monogram" aria-hidden="true">
                {channelMonogram(channel.name)}
              </span>
            )}
          </div>

          <div className="live-card-play-hover" aria-hidden="true">
            <span className="live-card-play-pill">
              <Play size={14} fill="currentColor" />
              <span>{nowPlaying ? 'Watching' : 'Tune In'}</span>
            </span>
          </div>
        </div>

        <div className="live-card-meta">
          <div className="live-card-name" title={channel.name}>
            {channel.name}
          </div>
          <div className="live-card-sub">
            <button
              type="button"
              className="live-country-code live-meta-trigger tabular"
              title={`Filter by ${channel.countryName}`}
              onClick={handleCountryClick}
            >
              {channel.country}
            </button>
            <button
              type="button"
              className="live-card-cat live-meta-trigger"
              title={`Filter by ${formatCategoryLabel(primaryCategory)}`}
              onClick={handleCategoryClick}
            >
              {formatCategoryLabel(primaryCategory)}
            </button>
            {channel.streams.length > 1 ? (
              <span className="live-card-feeds tabular" title={`${channel.streams.length} backup feeds available`}>
                {channel.streams.length} feeds
              </span>
            ) : null}
          </div>
        </div>
      </div>
    </article>
  );
});

const LiveChannelRow = memo(function LiveChannelRow({
  channel,
  favorite,
  nowPlaying,
  onSelect,
  onToggleFavorite,
  onFilterCategory,
  onFilterCountry
}: ChannelItemProps) {
  const [logoFailed, setLogoFailed] = useState(false);
  const primaryCategory = channel.categories.find((c) => !PLATFORM_SOURCE_SET.has(c)) || channel.categories[0] || 'general';
  const avatarStyle = useMemo(
    () => ({ '--live-hue': `${channelHue(channel.id)}` }) as CSSProperties,
    [channel.id]
  );

  return (
    <div
      className={`live-guide-row${nowPlaying ? ' is-playing' : ''}`}
      role="button"
      tabIndex={0}
      aria-label={`Watch ${channel.name} live (${channel.countryName})`}
      onClick={() => onSelect(channel)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(channel);
        }
      }}
    >
      <div className="live-guide-avatar" style={avatarStyle}>
        {channel.logoUrl && !logoFailed ? (
          <img
            src={channel.logoUrl}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setLogoFailed(true)}
          />
        ) : (
          <span>{channelMonogram(channel.name)}</span>
        )}
      </div>

      <div className="live-guide-main">
        <div className="live-guide-title-row">
          <span className="live-guide-name" title={channel.name}>
            {channel.name}
          </span>
          {nowPlaying ? (
            <span className="live-guide-playing">
              <span className="live-eq" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              Playing
            </span>
          ) : null}
        </div>
        <div className="live-guide-sub">
          <span>{channel.network || channel.countryName}</span>
          {channel.network && channel.countryName ? <span> · {channel.countryName}</span> : null}
        </div>
      </div>

      <div className="live-guide-tags">
        <button
          type="button"
          className="live-country-code live-meta-trigger tabular"
          title={`Filter by ${channel.countryName}`}
          onClick={(e) => {
            e.stopPropagation();
            onFilterCountry(channel.country);
          }}
        >
          {channel.country}
        </button>
        <button
          type="button"
          className="live-guide-cat live-meta-trigger"
          title={`Filter by ${formatCategoryLabel(primaryCategory)}`}
          onClick={(e) => {
            e.stopPropagation();
            onFilterCategory(primaryCategory);
          }}
        >
          {formatCategoryLabel(primaryCategory)}
        </button>
      </div>

      <div className="live-guide-stats tabular">
        <span className="live-guide-quality">{channel.quality || 'HD'}</span>
        <span className="live-guide-feeds">
          {channel.streams.length} {channel.streams.length === 1 ? 'feed' : 'feeds'}
        </span>
      </div>

      <div className="live-guide-actions">
        <button
          type="button"
          className={`live-fav-btn live-fav-inline${favorite ? ' active' : ''}`}
          aria-label={favorite ? `Remove ${channel.name} from favorites` : `Favorite ${channel.name}`}
          aria-pressed={favorite}
          title={favorite ? 'Remove favorite' : 'Favorite channel'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite(channel);
          }}
        >
          <Star size={14} fill={favorite ? 'currentColor' : 'none'} />
        </button>
        <span className="live-guide-watch">
          <Play size={13} fill="currentColor" />
          <span>Watch</span>
        </span>
      </div>
    </div>
  );
});

interface RecentChannelPillProps {
  channel: LiveChannel;
  active: boolean;
  onSelect: (channel: LiveChannel) => void;
}

const RecentChannelPill = memo(function RecentChannelPill({
  channel,
  active,
  onSelect
}: RecentChannelPillProps) {
  const [logoFailed, setLogoFailed] = useState(false);

  return (
    <button
      type="button"
      className={`live-recent-card${active ? ' is-playing' : ''}`}
      onClick={() => onSelect(channel)}
      title={`Tune back into ${channel.name}`}
    >
      <span className="live-recent-logo">
        {channel.logoUrl && !logoFailed ? (
          <img src={channel.logoUrl} alt="" loading="lazy" onError={() => setLogoFailed(true)} />
        ) : (
          <span>{channelMonogram(channel.name)}</span>
        )}
      </span>
      <span className="live-recent-info">
        <span className="live-recent-name">{channel.name}</span>
        <span className="live-recent-meta tabular">
          {channel.country} · {channel.network || formatCategoryLabel(channel.categories[0] || 'live')}
        </span>
      </span>
      <span className="live-recent-play" aria-hidden="true">
        <Play size={12} fill="currentColor" />
      </span>
    </button>
  );
});

export function LiveTvView({
  favoriteIds,
  recentChannels,
  activeChannelId = null,
  liveProxyUrl,
  onOpenSettings,
  onClearRecent,
  onToggleFavorite,
  onSelectChannel
}: LiveTvViewProps) {
  const hasProxy = Boolean(liveProxyUrl) || !isStaticMode;
  const [queryInput, setQueryInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [category, setCategory] = useState('');
  const [country, setCountry] = useState('');
  const [sortBy, setSortBy] = useState<LiveSortMode>('recommended');
  const [viewMode, setViewMode] = useState<LiveViewMode>('grid');
  const [httpsOnly, setHttpsOnly] = useState(() =>
    typeof window !== 'undefined' ? window.location.protocol === 'https:' && !hasProxy : false
  );
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  useEffect(() => {
    if (liveProxyUrl) {
      setHttpsOnly(false);
    }
  }, [liveProxyUrl]);

  const [channels, setChannels] = useState<LiveChannel[]>([]);
  const [categories, setCategories] = useState<LiveCategorySummary[]>([]);
  const [countries, setCountries] = useState<LiveCountrySummary[]>([]);
  const [totalAll, setTotalAll] = useState(0);
  const [filteredTotal, setFilteredTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const catRailRef = useRef<HTMLDivElement | null>(null);
  const sourceRailRef = useRef<HTMLDivElement | null>(null);
  const recentRailRef = useRef<HTMLDivElement | null>(null);
  const favoriteSnapshotRef = useRef<Map<string, LiveChannel>>(new Map());

  const catDrag = useHorizontalDragScroll(catRailRef);
  const sourceDrag = useHorizontalDragScroll(sourceRailRef);
  const recentDrag = useHorizontalDragScroll(recentRailRef);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeChannelId) return;
      const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
      if (e.key === '/' && (!activeTag || !['INPUT', 'TEXTAREA', 'SELECT'].includes(activeTag))) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeChannelId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(queryInput.trim());
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [queryInput]);

  const loadPage = useCallback(
    async (targetPage: number, append: boolean, forceRefresh: boolean, signal?: AbortSignal) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        const res = await fetchLiveChannels(
          {
            q: debouncedQuery || undefined,
            category: category || undefined,
            country: country || undefined,
            httpsOnly,
            page: targetPage,
            limit: PAGE_SIZE,
            refresh: forceRefresh
          },
          signal
        );
        if (signal?.aborted) return;

        for (const ch of res.channels) {
          favoriteSnapshotRef.current.set(ch.id, ch);
        }

        setChannels((prev) => {
          if (!append) return res.channels;
          const seen = new Set(prev.map((item) => item.id));
          return [...prev, ...res.channels.filter((item) => !seen.has(item.id))];
        });
        setCategories(res.categories);
        setCountries(res.countries);
        setTotalAll(res.total);
        setFilteredTotal(res.filteredTotal);
        setPage(res.page);
        setTotalPages(res.totalPages);
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : 'Unable to load live TV channels.');
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [debouncedQuery, category, country, httpsOnly]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadPage(1, false, reloadTick > 0, controller.signal);
    return () => controller.abort();
  }, [loadPage, reloadTick]);

  const { platformSources, genreCategories } = useMemo(() => {
    const byId = new Map(categories.map((cat) => [cat.id, cat]));
    const sources: LiveCategorySummary[] = [];
    for (const id of PLATFORM_SOURCE_ORDER) {
      const found = byId.get(id);
      if (found) sources.push(found);
    }
    const genres = categories.filter((cat) => !PLATFORM_SOURCE_SET.has(cat.id));
    return { platformSources: sources, genreCategories: genres };
  }, [categories]);

  const categoryNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const cat of categories) map.set(cat.id, cat.name);
    return map;
  }, [categories]);

  const countryNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of countries) map.set(c.code, c.name);
    return map;
  }, [countries]);

  const displayedChannels = useMemo(() => {
    let base: LiveChannel[];
    if (!favoritesOnly) {
      base = channels;
    } else {
      const fromCurrent = channels.filter((ch) => favoriteIds.has(ch.id));
      const seen = new Set(fromCurrent.map((ch) => ch.id));
      const extras: LiveChannel[] = [];
      for (const ch of recentChannels) {
        if (favoriteIds.has(ch.id) && !seen.has(ch.id)) {
          seen.add(ch.id);
          extras.push(ch);
        }
      }
      for (const id of favoriteIds) {
        if (seen.has(id)) continue;
        const saved = favoriteSnapshotRef.current.get(id);
        if (saved) extras.push(saved);
      }
      base = [...fromCurrent, ...extras];
    }

    if (sortBy === 'recommended') return base;
    const sorted = [...base];
    if (sortBy === 'az') {
      sorted.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortBy === 'feeds') {
      sorted.sort((a, b) => b.streams.length - a.streams.length || a.name.localeCompare(b.name));
    } else if (sortBy === 'quality') {
      sorted.sort((a, b) => qualityScore(b.quality) - qualityScore(a.quality) || a.name.localeCompare(b.name));
    }
    return sorted;
  }, [channels, favoritesOnly, favoriteIds, recentChannels, sortBy]);

  const handleSelect = useCallback(
    (ch: LiveChannel) => {
      onSelectChannel(ch, displayedChannels);
    },
    [onSelectChannel, displayedChannels]
  );

  const handleSelectRecent = useCallback(
    (ch: LiveChannel) => {
      const mergedList = displayedChannels.some((item) => item.id === ch.id)
        ? displayedChannels
        : [ch, ...displayedChannels];
      onSelectChannel(ch, mergedList);
    },
    [onSelectChannel, displayedChannels]
  );

  const handleRandomChannel = useCallback(() => {
    if (displayedChannels.length === 0) return;
    const pick = displayedChannels[Math.floor(Math.random() * displayedChannels.length)];
    onSelectChannel(pick, displayedChannels);
  }, [displayedChannels, onSelectChannel]);

  const handleRefresh = useCallback(() => {
    clearLiveChannelsCache();
    setReloadTick((v) => v + 1);
  }, []);

  const handleFilterCategory = useCallback((nextCategory: string) => {
    setFavoritesOnly(false);
    setCategory((prev) => (prev === nextCategory ? '' : nextCategory));
  }, []);

  const handleFilterCountry = useCallback((nextCountry: string) => {
    setFavoritesOnly(false);
    setCountry((prev) => (prev === nextCountry ? '' : nextCountry));
  }, []);

  const scrollCategoryRail = useCallback((dir: -1 | 1) => {
    const el = catRailRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(260, el.clientWidth * 0.65), behavior: 'smooth' });
  }, []);

  const hasActiveFilters = Boolean(debouncedQuery || category || country || favoritesOnly);

  const resetFilters = useCallback(() => {
    setQueryInput('');
    setDebouncedQuery('');
    setCategory('');
    setCountry('');
    setFavoritesOnly(false);
    setSortBy('recommended');
  }, []);

  return (
    <section className="nf-grid-page live-page" aria-label="Live TV Channels">
      <header className="live-header">
        <div className="live-header-left">
          <div className="live-title-line">
            <h1 className="nf-page-title">Live TV</h1>
            <span className="live-status-pill">
              <span className="live-signal-dot" aria-hidden="true" />
              ON AIR
            </span>
          </div>
          <p className="live-subtitle tabular">
            {totalAll > 0
              ? `${filteredTotal.toLocaleString()} of ${totalAll.toLocaleString()} live channels · ${countries.length.toLocaleString()} countries`
              : 'Live broadcasts worldwide'}
          </p>
        </div>

        <div className="live-header-actions">
          <button
            type="button"
            className={`live-toggle-pill${favoritesOnly ? ' active' : ''}`}
            aria-pressed={favoritesOnly}
            onClick={() => setFavoritesOnly((prev) => !prev)}
          >
            <Star size={14} fill={favoritesOnly ? 'currentColor' : 'none'} />
            <span>Favorites</span>
            {favoriteIds.size > 0 ? <span className="live-pill-count tabular">{favoriteIds.size}</span> : null}
          </button>

          <button
            type="button"
            className={`live-toggle-pill${httpsOnly ? ' active' : ''}`}
            aria-pressed={httpsOnly}
            title="Show HTTPS-compatible streams only"
            onClick={() => setHttpsOnly((prev) => !prev)}
          >
            <ShieldCheck size={14} />
            <span>HTTPS Only</span>
          </button>

          {isStaticMode ? (
            <button
              type="button"
              className={`live-toggle-pill${liveProxyUrl ? ' is-ok' : ''}`}
              title={
                liveProxyUrl
                  ? `Cloudflare Worker relay active: ${liveProxyUrl}`
                  : 'Configure a Cloudflare Worker stream proxy to play HTTP & CORS-blocked feeds'
              }
              onClick={onOpenSettings}
            >
              <Server size={14} />
              <span>{liveProxyUrl ? 'Proxy Active' : 'Setup Proxy'}</span>
            </button>
          ) : null}

          <button
            type="button"
            className="live-surf-btn"
            disabled={displayedChannels.length === 0}
            title="Tune immediately into a random live channel"
            onClick={handleRandomChannel}
          >
            <Shuffle size={15} />
            <span>Channel Surf</span>
          </button>

          <button
            type="button"
            className="nf-header-icon-btn"
            aria-label="Refresh live channels"
            title="Refresh directory"
            onClick={handleRefresh}
          >
            <RefreshCw size={16} className={loading ? 'spin' : undefined} />
          </button>
        </div>
      </header>

      {recentChannels.length > 0 && !debouncedQuery && !favoritesOnly ? (
        <section className="live-recent-section" aria-label="Recently watched live channels">
          <div className="live-section-head">
            <span className="live-section-label">
              <Clock size={13} aria-hidden="true" />
              <span>Jump Back In</span>
            </span>
            <button
              type="button"
              className="live-text-action"
              onClick={onClearRecent}
            >
              Clear
            </button>
          </div>
          <div
            ref={recentRailRef}
            className={`live-recent-rail${recentDrag.dragging ? ' is-dragging' : ''}`}
            {...recentDrag.dragHandlers}
          >
            {recentChannels.map((ch) => (
              <RecentChannelPill
                key={ch.id}
                channel={ch}
                active={ch.id === activeChannelId}
                onSelect={handleSelectRecent}
              />
            ))}
          </div>
        </section>
      ) : null}

      {platformSources.length > 0 ? (
        <div
          ref={sourceRailRef}
          className={`live-source-bar${sourceDrag.dragging ? ' is-dragging' : ''}`}
          role="group"
          aria-label="Filter by broadcast source"
          {...sourceDrag.dragHandlers}
        >
          <button
            type="button"
            className={`live-source-pill${category === '' ? ' active' : ''}`}
            aria-pressed={category === ''}
            onClick={() => setCategory('')}
          >
            <Tv size={13} aria-hidden="true" />
            <span>All Channels</span>
            {totalAll > 0 ? <span className="live-source-count tabular">{totalAll.toLocaleString()}</span> : null}
          </button>
          {platformSources.map((src) => {
            const active = category === src.id;
            return (
              <button
                key={src.id}
                type="button"
                className={`live-source-pill${active ? ' active' : ''}`}
                aria-pressed={active}
                onClick={() => setCategory(active ? '' : src.id)}
              >
                <span>{src.name}</span>
                <span className="live-source-count tabular">{src.count.toLocaleString()}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="live-toolbar">
        <div className="live-search-box">
          <Search size={16} className="live-search-icon" aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="text"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                if (queryInput) {
                  setQueryInput('');
                  setDebouncedQuery('');
                } else {
                  e.currentTarget.blur();
                }
              }
            }}
            placeholder="Search 18,000+ channels, networks, countries..."
            aria-label="Search live TV channels"
            className="live-search-input"
          />
          {queryInput ? (
            <button
              type="button"
              className="nf-search-clear"
              aria-label="Clear channel search"
              onClick={() => {
                setQueryInput('');
                setDebouncedQuery('');
              }}
            >
              <X size={15} />
            </button>
          ) : (
            <kbd className="live-kbd-hint" aria-hidden="true">/</kbd>
          )}
        </div>

        <div className="live-country-wrap">
          <Globe size={15} className="live-country-icon" aria-hidden="true" />
          <select
            aria-label="Filter by country"
            className="live-country-select"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
          >
            <option value="">All Countries ({countries.length || 180}+)</option>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name} ({c.count.toLocaleString()})
              </option>
            ))}
          </select>
        </div>

        <div className="live-sort-wrap">
          <SlidersHorizontal size={14} className="live-country-icon" aria-hidden="true" />
          <select
            aria-label="Sort channels"
            className="live-country-select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as LiveSortMode)}
          >
            <option value="recommended">Recommended</option>
            <option value="az">Name A–Z</option>
            <option value="feeds">Most Feeds</option>
            <option value="quality">Highest Quality</option>
          </select>
        </div>

        <div className="live-view-toggle" role="group" aria-label="View layout">
          <button
            type="button"
            className={`live-view-btn${viewMode === 'grid' ? ' active' : ''}`}
            aria-pressed={viewMode === 'grid'}
            title="Grid view"
            onClick={() => setViewMode('grid')}
          >
            <LayoutGrid size={15} />
          </button>
          <button
            type="button"
            className={`live-view-btn${viewMode === 'guide' ? ' active' : ''}`}
            aria-pressed={viewMode === 'guide'}
            title="TV Guide list view"
            onClick={() => setViewMode('guide')}
          >
            <List size={15} />
          </button>
        </div>
      </div>

      {genreCategories.length > 0 ? (
        <div className="live-cat-rail-wrap">
          <button
            type="button"
            className="live-rail-arrow is-left"
            aria-label="Scroll categories left"
            onClick={() => scrollCategoryRail(-1)}
          >
            <ChevronLeft size={16} />
          </button>
          <div
            ref={catRailRef}
            className={`live-cat-rail${catDrag.dragging ? ' is-dragging' : ''}`}
            role="group"
            aria-label="Filter by genre category"
            {...catDrag.dragHandlers}
          >
            {genreCategories.map((cat) => {
              const active = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  className={`nf-genre-chip live-cat-pill${active ? ' active' : ''}`}
                  aria-pressed={active}
                  onClick={() => setCategory(active ? '' : cat.id)}
                >
                  <span>{cat.name}</span>
                  <span className="live-chip-count tabular">{cat.count.toLocaleString()}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className="live-rail-arrow is-right"
            aria-label="Scroll categories right"
            onClick={() => scrollCategoryRail(1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      ) : null}

      {hasActiveFilters ? (
        <div className="live-active-filters" role="region" aria-label="Active filters">
          {debouncedQuery ? (
            <button
              type="button"
              className="live-filter-token"
              onClick={() => {
                setQueryInput('');
                setDebouncedQuery('');
              }}
            >
              <span>Search: &ldquo;{debouncedQuery}&rdquo;</span>
              <X size={13} />
            </button>
          ) : null}
          {category ? (
            <button type="button" className="live-filter-token" onClick={() => setCategory('')}>
              <span>{categoryNameMap.get(category) || formatCategoryLabel(category)}</span>
              <X size={13} />
            </button>
          ) : null}
          {country ? (
            <button type="button" className="live-filter-token" onClick={() => setCountry('')}>
              <span>{countryNameMap.get(country) || country}</span>
              <X size={13} />
            </button>
          ) : null}
          {favoritesOnly ? (
            <button type="button" className="live-filter-token" onClick={() => setFavoritesOnly(false)}>
              <span>Favorites Only</span>
              <X size={13} />
            </button>
          ) : null}
          <button type="button" className="live-text-action" onClick={resetFilters}>
            Clear all
          </button>
        </div>
      ) : null}

      {error ? (
        <div className="nf-state-panel" role="alert">
          <AlertCircle size={28} />
          <h3>Could not load Live TV directory</h3>
          <p>{error}</p>
          <div className="nf-state-actions">
            <button type="button" className="nf-play-btn" onClick={handleRefresh}>
              <RefreshCw size={16} />
              Try again
            </button>
          </div>
        </div>
      ) : loading ? (
        viewMode === 'guide' ? (
          <div className="live-guide-list" aria-busy="true" aria-label="Loading live channels">
            {Array.from({ length: 12 }).map((_, idx) => (
              <div key={idx} className="live-guide-skeleton" />
            ))}
          </div>
        ) : (
          <div className="live-grid" aria-busy="true" aria-label="Loading live channels">
            {Array.from({ length: 16 }).map((_, idx) => (
              <div key={idx} className="live-card-skeleton" />
            ))}
          </div>
        )
      ) : displayedChannels.length === 0 ? (
        <div className="nf-state-panel">
          {favoritesOnly ? <Star size={28} /> : <Tv size={28} />}
          <h3>{favoritesOnly ? 'No favorite channels yet' : 'No matching live channels'}</h3>
          <p>
            {favoritesOnly
              ? 'Click the star icon on any live channel to pin it here for instant access.'
              : 'Try broadening your search, clearing a source or country filter, or turning off HTTPS Only.'}
          </p>
          <button type="button" className="nf-ghost-btn" onClick={resetFilters}>
            Show all channels
          </button>
        </div>
      ) : (
        <>
          {viewMode === 'guide' ? (
            <div className="live-guide-list" role="list" aria-label="Live TV Guide">
              {displayedChannels.map((ch) => (
                <LiveChannelRow
                  key={ch.id}
                  channel={ch}
                  favorite={favoriteIds.has(ch.id)}
                  nowPlaying={ch.id === activeChannelId}
                  onSelect={handleSelect}
                  onToggleFavorite={onToggleFavorite}
                  onFilterCategory={handleFilterCategory}
                  onFilterCountry={handleFilterCountry}
                />
              ))}
            </div>
          ) : (
            <div className="live-grid">
              {displayedChannels.map((ch) => (
                <LiveChannelCard
                  key={ch.id}
                  channel={ch}
                  favorite={favoriteIds.has(ch.id)}
                  nowPlaying={ch.id === activeChannelId}
                  onSelect={handleSelect}
                  onToggleFavorite={onToggleFavorite}
                  onFilterCategory={handleFilterCategory}
                  onFilterCountry={handleFilterCountry}
                />
              ))}
            </div>
          )}

          {!favoritesOnly && page < totalPages ? (
            <div className="nf-load-more">
              <button
                type="button"
                className="nf-ghost-btn"
                disabled={loadingMore}
                onClick={() => loadPage(page + 1, true, false)}
              >
                <Radio size={15} />
                {loadingMore
                  ? 'Loading more channels...'
                  : `Load more (${(filteredTotal - channels.length).toLocaleString()} remaining)`}
              </button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
