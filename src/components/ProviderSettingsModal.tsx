import { useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, X } from 'lucide-react';
import { saveTmdbKey } from '../api';
import type { ProviderStatus } from '../types';

interface ProviderSettingsModalProps {
  status: ProviderStatus | null;
  onClose: () => void;
  onUpdated: (next: ProviderStatus) => void;
}

export function ProviderSettingsModal({ status, onClose, onUpdated }: ProviderSettingsModalProps) {
  const [tmdbKey, setTmdbKey] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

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
          ? 'TMDB API key verified and saved to .env.'
          : 'Switched back to keyless Apple TV + IMDb live feed.'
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
      setSuccess('Cleared TMDB key. Running on keyless live movie feeds.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear API key.');
    } finally {
      setSubmitting(false);
    }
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
                {status?.releasesProvider.name || 'Apple TV + IMDb Live Feed'}
              </div>
              <div className="provider-row-mode">
                {status?.releasesProvider.mode || 'Keyless Live Feed'}
              </div>
            </div>
            <span className="status-badge">
              <span className="live-dot" />
              Active
            </span>
          </div>
        </div>

        <form onSubmit={handleSave} className="field-group">
          <label htmlFor="tmdb-key-input" className="field-label">
            Optional TMDB API Key (v3 key or v4 Read Access Token)
          </label>
          <span className="field-help">
            No key is required to stream full movies or browse live releases. Add a free TMDB key anytime to unlock TMDB trending charts, full cast lists, and YouTube trailers.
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
              {submitting ? <Loader2 size={15} /> : null}
              Verify & Save Key
            </button>
            {status?.tmdbConfigured ? (
              <button
                type="button"
                className="btn btn-danger-outline"
                disabled={submitting}
                onClick={handleClear}
              >
                Remove Key
              </button>
            ) : null}
          </div>
        </form>
      </div>
    </div>
  );
}
