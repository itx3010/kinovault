import { useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, Server, X } from 'lucide-react';
import {
  hasStaticTmdbOverride,
  isStaticMode,
  loadStaticPlayerConfig,
  saveStaticPlayerConfig,
  saveTmdbKey
} from '../api';
import type { ProviderStatus } from '../types';

interface ProviderSettingsModalProps {
  status: ProviderStatus | null;
  onClose: () => void;
  onUpdated: (next: ProviderStatus) => void;
}

export function ProviderSettingsModal({ status, onClose, onUpdated }: ProviderSettingsModalProps) {
  const initialPlayer = isStaticMode ? loadStaticPlayerConfig() : { playerBaseUrl: 'https://example.com', serversJson: '' };

  const [tmdbKey, setTmdbKey] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [playerBaseUrl, setPlayerBaseUrl] = useState(initialPlayer.playerBaseUrl);
  const [serversJson, setServersJson] = useState(initialPlayer.serversJson);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [playerSuccess, setPlayerSuccess] = useState<string | null>(null);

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
    setPlayerSuccess('Reset player sources to default placeholders.');
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Live Movie API Settings"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="settings-dialog">
        <div className="section-header" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <KeyRound size={18} />
            <h2 className="section-title">Live Movie APIs</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close API settings">
            <X size={16} />
          </button>
        </div>

        <div className="provider-card-list">
          <div className="provider-row">
            <div>
              <div className="provider-row-name">
                {status?.watchProvider.name || 'Internet Archive Feature Films'}
              </div>
              <div className="provider-row-mode">
                {status?.watchProvider.mode || 'Full-Length Streaming (Keyless)'}
              </div>
            </div>
            <span className="status-badge">
              <span className="live-dot" />
              Active
            </span>
          </div>

          <div className="provider-row">
            <div>
              <div className="provider-row-name">
                {status?.releasesProvider.name || 'TMDB API'}
              </div>
              <div className="provider-row-mode">
                {status?.releasesProvider.mode || 'Add your TMDB API key'}
              </div>
            </div>
            <span className="status-badge">
              <span className="live-dot" />
              {status?.tmdbConfigured ? 'Active' : 'Setup'}
            </span>
          </div>
        </div>

        <form onSubmit={handleSave} className="field-group">
          <label htmlFor="tmdb-key-input" className="field-label">
            TMDB API Key (v3 key or v4 Read Access Token)
          </label>
          <span className="field-help">
            {isStaticMode
              ? 'Stored only in your browser (localStorage) — never uploaded to GitHub. Unlocks live TMDB trending, search, and IMDb lookup.'
              : 'Add a free TMDB key to unlock TMDB trending charts, multi-search, full cast lists, and IMDb lookup.'}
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
              Verify & Save Key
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
      </div>
    </div>
  );
}
