import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Film,
  KeyRound,
  Link2,
  Loader2,
  Play,
  Star,
  Tv
} from 'lucide-react';
import { resolveImdbId } from '../api';
import type { ImdbResolveResult, ProviderStatus } from '../types';
import { PosterImage } from './PosterImage';

interface ImdbPlayerTabProps {
  providerStatus: ProviderStatus | null;
}

const IMDB_REGEX = /tt\d+/i;

export function extractImdbId(input: string): string | null {
  const match = input.match(IMDB_REGEX);
  return match ? match[0].toLowerCase() : null;
}

export function buildPlayerEmbedUrl(
  baseUrl: string,
  result: Pick<ImdbResolveResult, 'mediaType' | 'tmdbId'>,
  season: number,
  episode: number
): string {
  const cleanBase = (baseUrl || 'https://example.com').replace(/\/+$/, '');
  if (result.mediaType === 'tv') {
    const safeSeason = Math.max(1, Math.floor(season) || 1);
    const safeEpisode = Math.max(1, Math.floor(episode) || 1);
    return `${cleanBase}/tv/${result.tmdbId}/${safeSeason}/${safeEpisode}?color=DC2626&autoplay=true&nextEpisode=true&episodeSelector=true`;
  }
  return `${cleanBase}/movie/${result.tmdbId}?color=DC2626&autoplay=true`;
}

export function ImdbPlayerTab({ providerStatus }: ImdbPlayerTabProps) {
  const [imdbInput, setImdbInput] = useState('');
  const [fallbackKey, setFallbackKey] = useState('');
  const [season, setSeason] = useState(1);
  const [episode, setEpisode] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resolved, setResolved] = useState<ImdbResolveResult | null>(null);

  const detectedId = useMemo(() => extractImdbId(imdbInput), [imdbInput]);
  const playerBaseUrl = resolved?.playerBaseUrl || providerStatus?.playerBaseUrl || 'https://example.com';
  const envTmdbReady = Boolean(providerStatus?.tmdbConfigured);

  const embedUrl = useMemo(() => {
    if (!resolved) return null;
    return buildPlayerEmbedUrl(playerBaseUrl, resolved, season, episode);
  }, [playerBaseUrl, resolved, season, episode]);

  const handleResolve = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const extracted = extractImdbId(imdbInput.trim());
    if (!extracted) {
      setError('Invalid input: could not extract an IMDb ID (expected format like tt0111161 or https://www.imdb.com/title/tt0111161/).');
      return;
    }

    if (!envTmdbReady && !fallbackKey.trim()) {
      setError('TMDB API key is missing. Add TMDB_API_KEY to .env or paste a TMDB key in the test key field below.');
      return;
    }

    setLoading(true);
    try {
      const data = await resolveImdbId(extracted, fallbackKey);
      setResolved(data);
      setSeason(1);
      setEpisode(1);
    } catch (err) {
      setResolved(null);
      setError(err instanceof Error ? err.message : 'Unable to resolve IMDb ID.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="imdb-shell" aria-label="IMDb to TMDB player resolver">
      <div className="imdb-panel">
        <div className="imdb-header">
          <div>
            <h1 className="imdb-heading">IMDb to TMDB Resolver &amp; Player</h1>
            <p className="imdb-sub">
              Paste any IMDb URL or raw <code>tt</code> ID to resolve its TMDB ID via <code>/3/find</code> and load the 16:9 configurable iframe player.
            </p>
          </div>
          <span className="meta-chip tabular" title="Configured via PLAYER_BASE_URL in .env">
            Base: {playerBaseUrl}
          </span>
        </div>

        <form onSubmit={handleResolve} className="imdb-form" noValidate>
          <div className="imdb-form-grid">
            <div className="field-group">
              <label htmlFor="imdb-url-input" className="field-label">
                IMDb URL or ID
              </label>
              <div className="imdb-input-row">
                <input
                  id="imdb-url-input"
                  type="text"
                  className={`field-input${error && !detectedId ? ' error' : ''}`}
                  value={imdbInput}
                  onChange={(e) => {
                    setImdbInput(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="https://www.imdb.com/title/tt0111161/ or tt0111161"
                  autoComplete="off"
                />
                <button type="submit" className="btn btn-primary" disabled={loading}>
                  {loading ? <Loader2 size={15} className="spin" /> : <Play size={15} fill="currentColor" />}
                  Resolve &amp; Load
                </button>
              </div>
              <div className="imdb-hint-row">
                {detectedId ? (
                  <span className="field-success tabular" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <CheckCircle2 size={13} />
                    Detected ID: {detectedId}
                  </span>
                ) : (
                  <span className="field-help">Extracts tt\d+ automatically</span>
                )}
                <div className="imdb-examples">
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() => setImdbInput('https://www.imdb.com/title/tt0111161/')}
                  >
                    Movie example
                  </button>
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() => setImdbInput('tt0903747')}
                  >
                    TV example
                  </button>
                </div>
              </div>
            </div>

            <div className="field-group">
              <label htmlFor="tmdb-fallback-key" className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <KeyRound size={14} />
                TMDB API Key {envTmdbReady ? '(optional override — .env active)' : '(required if not set in .env)'}
              </label>
              <input
                id="tmdb-fallback-key"
                type="password"
                className="field-input"
                value={fallbackKey}
                onChange={(e) => {
                  setFallbackKey(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={envTmdbReady ? 'Using TMDB_API_KEY from .env' : 'Paste TMDB v3 API key or v4 Bearer token'}
                autoComplete="off"
              />
              <span className="field-help">
                Reads <code>TMDB_API_KEY</code> from environment first; paste here to test immediately.
              </span>
            </div>
          </div>

          {error ? (
            <div className="imdb-error-banner" role="alert">
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          ) : null}
        </form>
      </div>

      {resolved && embedUrl ? (
        <div className="imdb-result-panel">
          <div className="imdb-result-bar">
            <div className="imdb-result-meta">
              <span className="status-badge">
                {resolved.mediaType === 'tv' ? <Tv size={12} /> : <Film size={12} />}
                {resolved.mediaType === 'tv' ? 'TV Series' : 'Movie'}
              </span>
              <strong className="imdb-result-title">{resolved.title}</strong>
              {resolved.year ? <span className="card-year tabular">{resolved.year}</span> : null}
              <span className="meta-chip tabular">
                {resolved.imdbId} → TMDB #{resolved.tmdbId}
              </span>
            </div>

            {resolved.mediaType === 'tv' ? (
              <div className="imdb-tv-controls">
                <label className="tv-num-field">
                  <span>Season</span>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={season}
                    onChange={(e) => setSeason(Math.max(1, Number(e.target.value) || 1))}
                    className="sort-select tabular tv-num-input"
                  />
                </label>
                <label className="tv-num-field">
                  <span>Episode</span>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    value={episode}
                    onChange={(e) => setEpisode(Math.max(1, Number(e.target.value) || 1))}
                    className="sort-select tabular tv-num-input"
                  />
                </label>
              </div>
            ) : null}
          </div>

          <div className="player-stage">
            <iframe
              key={embedUrl}
              src={embedUrl}
              title={`${resolved.title} player`}
              width="100%"
              height="100%"
              frameBorder="0"
              allowFullScreen
              allow="encrypted-media; autoplay *; fullscreen *"
              className="player-iframe"
            />
          </div>

          <div className="imdb-embed-footer">
            <div className="imdb-url-preview">
              <Link2 size={14} />
              <code className="tabular">{embedUrl}</code>
            </div>
          </div>

          <div className="theater-body">
            <div className="theater-poster">
              <PosterImage src={resolved.posterUrl} title={resolved.title} year={resolved.year} />
            </div>
            <div className="theater-info">
              <div className="chip-row">
                <span className="meta-chip tabular">IMDb: {resolved.imdbId}</span>
                <span className="meta-chip tabular">TMDB: {resolved.tmdbId}</span>
                {resolved.rating ? (
                  <span className="meta-chip rating-inline tabular">
                    <Star size={12} fill="currentColor" />
                    {resolved.rating.toFixed(1)}
                  </span>
                ) : null}
              </div>
              <p className="detail-summary">{resolved.overview}</p>
            </div>
          </div>
        </div>
      ) : (
        <div className="state-panel">
          <div className="state-icon">
            <Link2 size={22} />
          </div>
          <h3 className="state-title">Ready to resolve an IMDb title</h3>
          <p className="state-desc">
            Enter an IMDb URL or <code>tt</code> ID above. Movies open at <code>/movie/&#123;tmdbId&#125;</code> and TV shows reveal Season &amp; Episode selectors for <code>/tv/&#123;tmdbId&#125;/&#123;season&#125;/&#123;episode&#125;</code>.
          </p>
        </div>
      )}
    </section>
  );
}
