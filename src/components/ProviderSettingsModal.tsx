import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  Server,
  ShieldCheck,
  ShieldOff,
  Trash2,
  X
} from 'lucide-react';
import {
  hasStaticTmdbOverride,
  isStaticMode,
  loadStaticPlayerConfig,
  resolvePlayerUrls,
  saveStaticPlayerConfig,
  saveTmdbKey
} from '../api';
import { getRuntimeModeLabel } from '../capacitor';
import {
  clearWatchHistory,
  hasSavedLiveProxyOverride,
  loadLiveProxyUrl,
  loadPopupShield,
  loadPreferredServer,
  normalizeLiveProxyUrl,
  saveLiveProxyUrl,
  savePopupShield,
  savePreferredServer
} from '../storage';
import type { ProviderStatus } from '../types';

interface ProviderSettingsModalProps {
  status: ProviderStatus | null;
  watchHistoryCount?: number;
  onClose: () => void;
  onUpdated: (next: ProviderStatus) => void;
  onWatchHistoryCleared?: () => void;
  onLiveProxyUpdated?: (nextUrl: string) => void;
}

export function ProviderSettingsModal({
  status,
  watchHistoryCount = 0,
  onClose,
  onUpdated,
  onWatchHistoryCleared,
  onLiveProxyUpdated
}: ProviderSettingsModalProps) {
  const initialPlayer = isStaticMode
    ? loadStaticPlayerConfig()
    : { playerBaseUrl: 'https://example.com', serversJson: '' };

  const [tmdbKey, setTmdbKey] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [playerBaseUrl, setPlayerBaseUrl] = useState(initialPlayer.playerBaseUrl);
  const [serversJson, setServersJson] = useState(initialPlayer.serversJson);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [playerSuccess, setPlayerSuccess] = useState<string | null>(null);

  const [liveProxyInput, setLiveProxyInput] = useState(() => loadLiveProxyUrl());
  const [liveProxySubmitting, setLiveProxySubmitting] = useState(false);
  const [liveProxyError, setLiveProxyError] = useState<string | null>(null);
  const [liveProxySuccess, setLiveProxySuccess] = useState<string | null>(null);

  const [availableServers, setAvailableServers] = useState<string[]>([]);
  const [preferredServer, setPreferredServer] = useState<string>(() => loadPreferredServer());
  const [popupShield, setPopupShield] = useState<boolean>(() => loadPopupShield());
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [historyClearedNotice, setHistoryClearedNotice] = useState(false);
  const [serverRefreshTick, setServerRefreshTick] = useState(0);

  const appVersion = typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : '1.1.0';
  const runtimeMode = getRuntimeModeLabel();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    const controller = new AbortController();
    resolvePlayerUrls({ type: 'movie', id: '278' }, controller.signal)
      .then((res) => {
        const seen = new Set<string>();
        const names: string[] = [];
        for (const entry of [...res.servers, ...res.backups]) {
          const clean = entry.name.trim();
          if (!clean || seen.has(clean.toLowerCase())) continue;
          seen.add(clean.toLowerCase());
          names.push(clean);
        }
        setAvailableServers(names);
      })
      .catch(() => setAvailableServers([]));
    return () => controller.abort();
  }, [serverRefreshTick]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      const res = await saveTmdbKey(tmdbKey);
      onUpdated(res.status);
      setTmdbKey('');
      setSuccess(
        res.status.tmdbConfigured
          ? isStaticMode
            ? 'TMDB API key verified and saved locally in this browser.'
            : 'TMDB API key verified and saved to .env.'
          : 'Cleared TMDB key.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify API key.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClear = async () => {
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      const res = await saveTmdbKey('');
      onUpdated(res.status);
      setSuccess(
        res.status.tmdbConfigured
          ? 'Removed browser override. Using default build TMDB key.'
          : 'Cleared TMDB key.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear API key.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSavePlayerConfig = (e: React.FormEvent) => {
    e.preventDefault();
    setPlayerError(null);
    setPlayerSuccess(null);
    try {
      const nextStatus = saveStaticPlayerConfig({ playerBaseUrl, serversJson });
      onUpdated(nextStatus);
      setServerRefreshTick((v) => v + 1);
      setPlayerSuccess('Player configuration saved locally in this browser.');
    } catch (err) {
      setPlayerError(err instanceof Error ? err.message : 'Invalid player configuration.');
    }
  };

  const handleResetPlayerConfig = () => {
    setPlayerError(null);
    setPlayerSuccess(null);
    const nextStatus = saveStaticPlayerConfig({ playerBaseUrl: 'https://example.com', serversJson: '' });
    setPlayerBaseUrl('https://example.com');
    setServersJson('');
    onUpdated(nextStatus);
    setServerRefreshTick((v) => v + 1);
    setPlayerSuccess('Reset player sources to default placeholders.');
  };

  const handlePreferredServerChange = (next: string) => {
    setPreferredServer(next);
    savePreferredServer(next);
  };

  const handleTogglePopupShield = () => {
    setPopupShield((prev) => {
      const next = !prev;
      savePopupShield(next);
      return next;
    });
  };

  const handleConfirmClearHistory = () => {
    clearWatchHistory();
    setConfirmClearHistory(false);
    setHistoryClearedNotice(true);
    onWatchHistoryCleared?.();
  };

  const handleSaveLiveProxy = async (e: React.FormEvent) => {
    e.preventDefault();
    setLiveProxyError(null);
    setLiveProxySuccess(null);
    const trimmed = liveProxyInput.trim();
    if (!trimmed) {
      const next = saveLiveProxyUrl('');
      const effective = loadLiveProxyUrl();
      setLiveProxyInput(effective);
      onLiveProxyUpdated?.(effective);
      setLiveProxySuccess(
        effective
          ? 'Cleared browser override. Using default build proxy URL.'
          : next
            ? 'Updated proxy URL.'
            : 'Cleared Live TV Stream Proxy URL.'
      );
      return;
    }

    const normalized = normalizeLiveProxyUrl(trimmed);
    if (!normalized) {
      setLiveProxyError('Enter a valid https:// Cloudflare Worker URL (e.g. https://kinovault-live-proxy.name.workers.dev).');
      return;
    }

    setLiveProxySubmitting(true);
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch(`${normalized}/?health=1`, {
          signal: controller.signal,
          headers: { Accept: 'application/json' }
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          throw new Error(`Proxy health check failed (HTTP ${res.status}).`);
        }
      } finally {
        window.clearTimeout(timer);
      }

      const saved = saveLiveProxyUrl(normalized);
      setLiveProxyInput(saved);
      onLiveProxyUpdated?.(saved);
      setLiveProxySuccess('Live TV proxy verified and saved. HTTP & CORS-blocked channels will now relay through it.');
    } catch (err) {
      setLiveProxyError(
        err instanceof Error
          ? `${err.message} Verify the Worker is deployed and allows CORS.`
          : 'Could not reach the proxy URL.'
      );
    } finally {
      setLiveProxySubmitting(false);
    }
  };

  const handleClearLiveProxy = () => {
    setLiveProxyError(null);
    setLiveProxySuccess(null);
    saveLiveProxyUrl('');
    const effective = loadLiveProxyUrl();
    setLiveProxyInput(effective);
    onLiveProxyUpdated?.(effective);
    setLiveProxySuccess(
      effective ? 'Removed browser override. Using build-configured proxy URL.' : 'Live TV Stream Proxy cleared.'
    );
  };

  const serverChoices =
    preferredServer && !availableServers.some((name) => name.toLowerCase() === preferredServer.toLowerCase())
      ? [preferredServer, ...availableServers]
      : availableServers;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="settings-dialog">
        <div className="section-header" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <KeyRound size={18} />
            <h2 className="section-title">Settings</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close settings">
            <X size={16} />
          </button>
        </div>

        <div className="provider-card-list">
          <div className="provider-row">
            <div>
              <div className="provider-row-name">
                {status?.releasesProvider.name || 'TMDB API'}
              </div>
              <div className="provider-row-mode">
                {status?.releasesProvider.mode || 'Add your TMDB API key'}
              </div>
            </div>
            <span className={`status-badge${status?.tmdbConfigured ? '' : ' warn'}`}>
              <span className="live-dot" />
              {status?.tmdbConfigured ? 'Active' : 'Setup'}
            </span>
          </div>
        </div>

        <div className="settings-section settings-divider">
          <div className="settings-section-title">Playback &amp; Safety</div>

          <div className="field-group">
            <label htmlFor="preferred-server-select" className="field-label">
              Preferred default server
            </label>
            <span className="field-help">
              Used when opening a title for the first time. Individual titles still remember the last server you picked.
            </span>
            <select
              id="preferred-server-select"
              className="field-input settings-select"
              value={preferredServer}
              onChange={(e) => handlePreferredServerChange(e.target.value)}
            >
              <option value="">Auto (first available server)</option>
              {serverChoices.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div className="settings-toggle-row">
            <div className="settings-toggle-copy">
              <div className="field-label">Popup Shield (Embed Sandbox)</div>
              <span className="field-help">
                Blocks popup windows and top-level redirects inside player embeds. Turn OFF if a specific server refuses to load.
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={popupShield}
              className={`nfi-control-pill nfi-shield-btn ${popupShield ? 'on' : 'off'}`}
              onClick={handleTogglePopupShield}
            >
              {popupShield ? <ShieldCheck size={15} /> : <ShieldOff size={15} />}
              <span>{popupShield ? 'ON' : 'OFF'}</span>
            </button>
          </div>

          <div className="settings-history-row">
            <div className="settings-toggle-copy">
              <div className="field-label">Continue Watching history</div>
              <span className="field-help">
                {watchHistoryCount > 0
                  ? `${watchHistoryCount} ${watchHistoryCount === 1 ? 'title' : 'titles'} saved locally.`
                  : 'No watch history saved.'}
              </span>
            </div>

            {confirmClearHistory ? (
              <div className="settings-inline-confirm" role="alert">
                <span>Clear all?</span>
                <button
                  type="button"
                  className="btn btn-danger-outline btn-compact"
                  onClick={handleConfirmClearHistory}
                >
                  Confirm
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-compact"
                  onClick={() => setConfirmClearHistory(false)}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-danger-outline btn-compact"
                disabled={watchHistoryCount === 0}
                onClick={() => {
                  setHistoryClearedNotice(false);
                  setConfirmClearHistory(true);
                }}
              >
                <Trash2 size={14} />
                Clear history
              </button>
            )}
          </div>
          {historyClearedNotice ? (
            <div className="field-success" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={14} />
              Watch history cleared.
            </div>
          ) : null}
        </div>

        <form onSubmit={handleSaveLiveProxy} className="field-group settings-divider">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <label htmlFor="live-proxy-input" className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Server size={14} />
              Live TV Stream Proxy (Cloudflare Worker)
            </label>
            <span className={`status-badge${loadLiveProxyUrl() ? '' : ' warn'}`}>
              <span className="live-dot" />
              {loadLiveProxyUrl() ? 'Active' : 'Not set'}
            </span>
          </div>
          <span className="field-help">
            Deploy <code>cloudflare-worker/live-proxy.js</code> on Cloudflare Workers (free plan) and paste its{' '}
            <code>https://...workers.dev</code> URL here to play HTTP and CORS-blocked public Live TV channels on GitHub Pages.
          </span>
          <input
            id="live-proxy-input"
            type="url"
            value={liveProxyInput}
            onChange={(e) => setLiveProxyInput(e.target.value)}
            placeholder="https://kinovault-live-proxy.yourname.workers.dev"
            className={`field-input${liveProxyError ? ' error' : ''}`}
            autoComplete="off"
          />
          {liveProxyError ? <div className="field-error">{liveProxyError}</div> : null}
          {liveProxySuccess ? (
            <div className="field-success" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={14} />
              {liveProxySuccess}
            </div>
          ) : null}
          <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
            <button type="submit" className="btn btn-primary" disabled={liveProxySubmitting || !liveProxyInput.trim()}>
              {liveProxySubmitting ? <Loader2 size={15} className="spin" /> : null}
              Verify &amp; Save Proxy
            </button>
            {hasSavedLiveProxyOverride() ? (
              <button
                type="button"
                className="btn btn-danger-outline"
                disabled={liveProxySubmitting}
                onClick={handleClearLiveProxy}
              >
                Clear
              </button>
            ) : null}
          </div>
        </form>

        <form onSubmit={handleSave} className="field-group settings-divider">
          <label htmlFor="tmdb-key-input" className="field-label">
            TMDB API Key (v3 key or v4 Read Access Token)
          </label>
          <span className="field-help">
            {isStaticMode
              ? 'Stored only in your browser (localStorage) — never uploaded to GitHub. Unlocks live TMDB trending, search, and episodes.'
              : 'Add a free TMDB key to unlock TMDB trending charts, multi-search, full cast lists, and episode guides.'}
          </span>
          <input
            id="tmdb-key-input"
            type="password"
            value={tmdbKey}
            onChange={(e) => setTmdbKey(e.target.value)}
            placeholder="Paste TMDB v3 API key or v4 Bearer token"
            className={`field-input${error ? ' error' : ''}`}
            autoComplete="off"
          />
          {error ? <div className="field-error">{error}</div> : null}
          {success ? (
            <div className="field-success" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={14} />
              {success}
            </div>
          ) : null}

          <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
            <button type="submit" className="btn btn-primary" disabled={submitting || !tmdbKey.trim()}>
              {submitting ? <Loader2 size={15} className="spin" /> : null}
              Verify &amp; Save Key
            </button>
            {(!isStaticMode && status?.tmdbConfigured) || (isStaticMode && hasStaticTmdbOverride()) ? (
              <button
                type="button"
                className="btn btn-danger-outline"
                disabled={submitting}
                onClick={handleClear}
              >
                {isStaticMode ? 'Remove Override' : 'Remove Key'}
              </button>
            ) : null}
          </div>
        </form>

        {isStaticMode ? (
          <form onSubmit={handleSavePlayerConfig} className="field-group settings-divider">
            <label htmlFor="player-base-input" className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Server size={14} />
              Player Sources (Browser Only)
            </label>
            <span className="field-help">
              Optional private config stored only in this browser. Paste your servers JSON matching <code>server/servers.example.json</code> or set a default player base URL.
            </span>
            <input
              id="player-base-input"
              type="url"
              value={playerBaseUrl}
              onChange={(e) => setPlayerBaseUrl(e.target.value)}
              placeholder="https://example.com"
              className="field-input"
              autoComplete="off"
            />
            <textarea
              id="player-servers-json"
              value={serversJson}
              onChange={(e) => setServersJson(e.target.value)}
              placeholder='{"servers":[{"name":"Server 1","movie":"https://example.com/movie/{id}","tv":"https://example.com/tv/{id}/{season}/{episode}"}],"backups":[]}'
              className={`field-textarea${playerError ? ' error' : ''}`}
              rows={4}
              spellCheck={false}
            />
            {playerError ? <div className="field-error">{playerError}</div> : null}
            {playerSuccess ? (
              <div className="field-success" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <CheckCircle2 size={14} />
                {playerSuccess}
              </div>
            ) : null}
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              <button type="submit" className="btn btn-secondary">
                Save Player Config
              </button>
              <button type="button" className="btn btn-danger-outline" onClick={handleResetPlayerConfig}>
                Reset
              </button>
            </div>
          </form>
        ) : null}

        <div className="settings-footer settings-divider">
          <span className="settings-version tabular">KinoVault v{appVersion}</span>
          <span className="settings-mode-badge">{runtimeMode}</span>
        </div>
      </div>
    </div>
  );
}

export default ProviderSettingsModal;
