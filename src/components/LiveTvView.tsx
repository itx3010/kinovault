import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Globe,
  Play,
  Radio,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Shuffle,
  Star,
  Tv,
  X
} from 'lucide-react';
import { clearLiveChannelsCache, fetchLiveChannels, isStaticMode } from '../api';
import type { LiveCategorySummary, LiveChannel, LiveCountrySummary } from '../types';

interface LiveTvViewProps {
  favoriteIds: Set<string>;
  liveProxyUrl: string;
  onOpenSettings: () => void;
  onToggleFavorite: (channel: LiveChannel) => void;
  onSelectChannel: (channel: LiveChannel, channelList: LiveChannel[]) => void;
}

const PAGE_SIZE = 48;
const SEARCH_DEBOUNCE_MS = 220;

function channelMonogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase() || 'TV';
}

interface LiveChannelCardProps {
  channel: LiveChannel;
  favorite: boolean;
  onSelect: (channel: LiveChannel) => void;
  onToggleFavorite: (channel: LiveChannel) => void;
}

const LiveChannelCard = memo(function LiveChannelCard({
  channel,
  favorite,
  onSelect,
  onToggleFavorite
}: LiveChannelCardProps) {
  const [logoFailed, setLogoFailed] = useState(false);
  const primaryCategory = channel.categories[0] || 'general';

  return (
    <article className="live-card">
      <div
        className="live-card-body"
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
        <div className="live-card-stage">
          <div className="live-card-top">
            <span className="live-card-badge">
              <span className="live-pill-dot" />
              LIVE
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
            <span className="live-card-play-circle">
              <Play size={18} fill="currentColor" />
            </span>
          </div>
        </div>

        <div className="live-card-meta">
          <div className="live-card-name" title={channel.name}>
            {channel.name}
          </div>
          <div className="live-card-sub">
            <span className="live-country-code tabular" title={channel.countryName}>
              {channel.country}
            </span>
            <span className="live-card-cat">{primaryCategory}</span>
            {channel.streams.length > 1 ? (
              <span className="live-card-feeds tabular">{channel.streams.length} feeds</span>
            ) : null}
          </div>
        </div>
      </div>
    </article>
  );
});

export function LiveTvView({
  favoriteIds,
  liveProxyUrl,
  onOpenSettings,
  onToggleFavorite,
  onSelectChannel
}: LiveTvViewProps) {
  const hasProxy = Boolean(liveProxyUrl) || !isStaticMode;
  const [queryInput, setQueryInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [category, setCategory] = useState('');
  const [country, setCountry] = useState('');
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

  const favoriteSnapshotRef = useRef<Map<string, LiveChannel>>(new Map());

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

  const displayedChannels = useMemo(() => {
    if (!favoritesOnly) return channels;
    const fromCurrent = channels.filter((ch) => favoriteIds.has(ch.id));
    const seen = new Set(fromCurrent.map((ch) => ch.id));
    const extras: LiveChannel[] = [];
    for (const id of favoriteIds) {
      if (seen.has(id)) continue;
      const saved = favoriteSnapshotRef.current.get(id);
      if (saved) extras.push(saved);
    }
    return [...fromCurrent, ...extras];
  }, [channels, favoritesOnly, favoriteIds]);

  const handleSelect = useCallback(
    (ch: LiveChannel) => {
      onSelectChannel(ch, displayedChannels);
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

  const hasActiveFilters = Boolean(debouncedQuery || category || country || favoritesOnly);

  const resetFilters = () => {
    setQueryInput('');
    setDebouncedQuery('');
    setCategory('');
    setCountry('');
    setFavoritesOnly(false);
  };

  return (
    <section className="nf-grid-page live-page" aria-label="Live TV Channels">
      <div className="live-header">
        <div className="live-header-left">
          <div className="live-title-line">
            <h1 className="nf-page-title">Live TV</h1>
            <span className="live-pill-badge">
              <span className="live-pill-dot" />
              LIVE
            </span>
          </div>
          <p className="live-subtitle tabular">
            {totalAll > 0
              ? `${filteredTotal.toLocaleString()} of ${totalAll.toLocaleString()} public live channels worldwide`
              : 'Public live TV channels worldwide'}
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
            {favoriteIds.size > 0 ? <span className="tabular">({favoriteIds.size})</span> : null}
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
              className={`live-toggle-pill${liveProxyUrl ? ' active' : ''}`}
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
            className="nf-ghost-btn live-action-btn"
            disabled={displayedChannels.length === 0}
            title="Tune to a random live channel"
            onClick={handleRandomChannel}
          >
            <Shuffle size={15} />
            <span>Surprise</span>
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
      </div>

      <div className="live-toolbar">
        <div className="live-search-box">
          <Search size={16} className="live-search-icon" aria-hidden="true" />
          <input
            type="text"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder="Search live channels, networks, countries..."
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
          ) : null}
        </div>

        <div className="live-country-wrap">
          <Globe size={15} className="live-country-icon" aria-hidden="true" />
          <select
            aria-label="Filter by country"
            className="live-country-select"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
          >
            <option value="">All Countries ({countries.length || 200}+)</option>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name} ({c.count.toLocaleString()})
              </option>
            ))}
          </select>
        </div>

        {hasActiveFilters ? (
          <button type="button" className="nf-ghost-btn live-reset-btn" onClick={resetFilters}>
            Reset
          </button>
        ) : null}
      </div>

      {categories.length > 0 ? (
        <div className="nf-genre-chips live-cat-chips" role="group" aria-label="Filter by channel category">
          <button
            type="button"
            className={`nf-genre-chip${category === '' ? ' active' : ''}`}
            aria-pressed={category === ''}
            onClick={() => setCategory('')}
          >
            All Categories
          </button>
          {categories.map((cat) => {
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                className={`nf-genre-chip${active ? ' active' : ''}`}
                aria-pressed={active}
                onClick={() => setCategory(cat.id)}
              >
                <span>{cat.name}</span>
                <span className="live-chip-count tabular">{cat.count.toLocaleString()}</span>
              </button>
            );
          })}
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
        <div className="live-grid" aria-busy="true" aria-label="Loading live channels">
          {Array.from({ length: 16 }).map((_, idx) => (
            <div key={idx} className="live-card-skeleton" />
          ))}
        </div>
      ) : displayedChannels.length === 0 ? (
        <div className="nf-state-panel">
          {favoritesOnly ? <Star size={28} /> : <Tv size={28} />}
          <h3>{favoritesOnly ? 'No favorite channels yet' : 'No matching live channels'}</h3>
          <p>
            {favoritesOnly
              ? 'Click the star icon on any live channel card to pin it here for quick access.'
              : 'Try broadening your search, switching country, or turning off HTTPS Only.'}
          </p>
          <button type="button" className="nf-ghost-btn" onClick={resetFilters}>
            Show all channels
          </button>
        </div>
      ) : (
        <>
          <div className="live-grid">
            {displayedChannels.map((ch) => (
              <LiveChannelCard
                key={ch.id}
                channel={ch}
                favorite={favoriteIds.has(ch.id)}
                onSelect={handleSelect}
                onToggleFavorite={onToggleFavorite}
              />
            ))}
          </div>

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
