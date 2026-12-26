import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileVideo,
  Film,
  HardDrive,
  Link2,
  Loader2,
  Play,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import { formatBytes, getDownloadBlob } from '../downloadsDb';
import type { DownloadItem, MovieSummary } from '../types';
import { PosterImage } from './PosterImage';

interface DownloadsViewProps {
  downloads: DownloadItem[];
  profileName: string;
  onBrowseHome: () => void;
  onOpenStream: (movie: MovieSummary) => void;
  onDownloadUrl: (input: { title: string; url: string; existingItem?: DownloadItem }) => Promise<void>;
  onImportLocalFile: (file: File, existingItem?: DownloadItem) => Promise<void>;
  onRemoveDownload: (key: string) => Promise<void>;
}

type DownloadFilter = 'all' | 'ready' | 'saved';

function safeFileName(item: DownloadItem): string {
  const ep = item.season && item.episode ? `-S${item.season}E${item.episode}` : '';
  const base = `${item.movie.title}${ep}`.replace(/[^a-z0-9._-]+/gi, '_').replace(/^_+|_+$/g, '') || 'video';
  const ext = item.mimeType?.includes('webm') ? 'webm' : 'mp4';
  return `${base}.${ext}`;
}

export function DownloadsView({
  downloads,
  profileName,
  onBrowseHome,
  onOpenStream,
  onDownloadUrl,
  onImportLocalFile,
  onRemoveDownload
}: DownloadsViewProps) {
  const [filter, setFilter] = useState<DownloadFilter>('all');
  const [urlPanelOpen, setUrlPanelOpen] = useState(false);
  const [urlTitle, setUrlTitle] = useState('');
  const [urlValue, setUrlValue] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [submittingUrl, setSubmittingUrl] = useState(false);

  const [offlinePlayback, setOfflinePlayback] = useState<{ item: DownloadItem; objectUrl: string } | null>(null);
  const [attachTarget, setAttachTarget] = useState<DownloadItem | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (offlinePlayback?.objectUrl) {
        URL.revokeObjectURL(offlinePlayback.objectUrl);
      }
    };
  }, [offlinePlayback]);

  useEffect(() => {
    if (!offlinePlayback) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOfflinePlayback(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [offlinePlayback]);

  const { readyCount, savedCount, totalBytes } = useMemo(() => {
    let ready = 0;
    let saved = 0;
    let bytes = 0;
    for (const item of downloads) {
      if (item.hasLocalBlob && item.status === 'ready') {
        ready += 1;
        bytes += item.sizeBytes || 0;
      } else {
        saved += 1;
      }
    }
    return { readyCount: ready, savedCount: saved, totalBytes: bytes };
  }, [downloads]);

  const visibleItems = useMemo(() => {
    if (filter === 'ready') return downloads.filter((d) => d.hasLocalBlob && d.status === 'ready');
    if (filter === 'saved') return downloads.filter((d) => !d.hasLocalBlob || d.status !== 'ready');
    return downloads;
  }, [downloads, filter]);

  const handlePlayOffline = useCallback(async (item: DownloadItem) => {
    const blob = await getDownloadBlob(item.key);
    if (!blob) return;
    const objectUrl = URL.createObjectURL(blob);
    setOfflinePlayback({ item, objectUrl });
  }, []);

  const handleExportToDisk = useCallback(async (item: DownloadItem) => {
    const blob = await getDownloadBlob(item.key);
    if (!blob) return;
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = safeFileName(item);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  }, []);

  const triggerFilePicker = (target: DownloadItem | null) => {
    setAttachTarget(target);
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await onImportLocalFile(file, attachTarget || undefined);
    setAttachTarget(null);
  };

  const handleUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = urlValue.trim();
    if (!/^https?:\/\//i.test(cleanUrl)) {
      setUrlError('Enter a valid http:// or https:// direct video URL (e.g. .mp4 or .webm).');
      return;
    }
    setUrlError(null);
    setSubmittingUrl(true);
    try {
      const fallbackTitle = cleanUrl.split('/').pop()?.split('?')[0]?.replace(/\.[a-z0-9]{2,4}$/i, '') || 'Downloaded Video';
      await onDownloadUrl({
        title: urlTitle.trim() || fallbackTitle,
        url: cleanUrl
      });
      setUrlTitle('');
      setUrlValue('');
      setUrlPanelOpen(false);
    } catch (err) {
      setUrlError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setSubmittingUrl(false);
    }
  };

  return (
    <section className="nf-grid-page dl-page" aria-label="Downloads">
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,.mp4,.webm,.mkv,.mov"
        className="sr-only"
        onChange={handleFileChange}
      />

      <header className="dl-header">
        <div className="dl-header-left">
          <div className="dl-title-row">
            <h1 className="nf-page-title">Downloads</h1>
            <span className="dl-profile-chip">{profileName}</span>
          </div>
          <p className="dl-subtitle tabular">
            <HardDrive size={13} aria-hidden="true" />
            <span>
              {totalBytes > 0 ? `${formatBytes(totalBytes)} offline storage used` : 'No offline video files stored yet'}
              {downloads.length > 0 ? ` · ${downloads.length} ${downloads.length === 1 ? 'item' : 'items'}` : ''}
            </span>
          </p>
        </div>

        <div className="dl-header-actions">
          <button
            type="button"
            className={`live-toggle-pill${urlPanelOpen ? ' active' : ''}`}
            onClick={() => setUrlPanelOpen((prev) => !prev)}
          >
            <Link2 size={14} />
            <span>Download URL</span>
          </button>
          <button
            type="button"
            className="live-surf-btn"
            onClick={() => triggerFilePicker(null)}
          >
            <Upload size={14} />
            <span>Import Video</span>
          </button>
        </div>
      </header>

      {urlPanelOpen ? (
        <form className="dl-url-panel" onSubmit={handleUrlSubmit}>
          <div className="dl-url-fields">
            <input
              type="text"
              value={urlTitle}
              onChange={(e) => setUrlTitle(e.target.value)}
              placeholder="Title (optional)"
              aria-label="Download title"
              className="dl-input"
            />
            <input
              type="url"
              required
              value={urlValue}
              onChange={(e) => setUrlValue(e.target.value)}
              placeholder="https://example.com/movie.mp4"
              aria-label="Direct video URL"
              className="dl-input dl-input-url"
            />
            <button type="submit" className="nf-play-btn dl-submit-btn" disabled={submittingUrl || !urlValue.trim()}>
              {submittingUrl ? <Loader2 size={15} className="spin" /> : <Download size={15} />}
              <span>{submittingUrl ? 'Saving...' : 'Download'}</span>
            </button>
          </div>
          {urlError ? (
            <p className="dl-error-text" role="alert">
              <AlertCircle size={13} />
              <span>{urlError}</span>
            </p>
          ) : (
            <p className="dl-hint-text">
              Downloads direct MP4/WebM links into offline browser storage so they play inside 101 without internet.
            </p>
          )}
        </form>
      ) : null}

      {downloads.length > 0 ? (
        <div className="dl-filters" role="group" aria-label="Filter downloads">
          <button
            type="button"
            className={`live-source-pill${filter === 'all' ? ' active' : ''}`}
            onClick={() => setFilter('all')}
          >
            <span>All</span>
            <span className="live-source-count tabular">{downloads.length}</span>
          </button>
          <button
            type="button"
            className={`live-source-pill${filter === 'ready' ? ' active' : ''}`}
            onClick={() => setFilter('ready')}
          >
            <span>Offline Ready</span>
            <span className="live-source-count tabular">{readyCount}</span>
          </button>
          <button
            type="button"
            className={`live-source-pill${filter === 'saved' ? ' active' : ''}`}
            onClick={() => setFilter('saved')}
          >
            <span>Saved Queue</span>
            <span className="live-source-count tabular">{savedCount}</span>
          </button>
        </div>
      ) : null}

      {visibleItems.length === 0 ? (
        <div className="nf-state-panel">
          <Download size={30} />
          <h3>{downloads.length === 0 ? 'Your downloads library is empty' : 'No downloads in this filter'}</h3>
          <p>
            {downloads.length === 0
              ? 'Save movies or episodes from any title details screen, download direct video URLs, or import local video files to watch offline inside 101.'
              : 'Switch filters above to see your other saved or offline items.'}
          </p>
          <div className="nf-state-actions">
            <button type="button" className="nf-play-btn" onClick={onBrowseHome}>
              <Film size={15} />
              Browse Titles
            </button>
            <button type="button" className="nf-ghost-btn" onClick={() => triggerFilePicker(null)}>
              <Upload size={15} />
              Import Video File
            </button>
          </div>
        </div>
      ) : (
        <div className="dl-list" role="list">
          {visibleItems.map((item) => {
            const isReady = item.hasLocalBlob && item.status === 'ready';
            const isDownloading = item.status === 'downloading';
            const episodeTag =
              item.movie.mediaType === 'tv' && item.season && item.episode
                ? `S${item.season}:E${item.episode}${item.episodeName ? ` · ${item.episodeName}` : ''}`
                : null;

            return (
              <article key={item.key} className="dl-row" role="listitem">
                <div className="dl-poster">
                  <PosterImage
                    src={item.movie.posterUrl || item.movie.backdropUrl}
                    title={item.movie.title}
                    year={item.movie.year}
                  />
                </div>

                <div className="dl-info">
                  <div className="dl-item-title-row">
                    <h3 className="dl-item-title" title={item.movie.title}>
                      {item.movie.title}
                    </h3>
                    {episodeTag ? <span className="dl-ep-badge tabular">{episodeTag}</span> : null}
                  </div>

                  <div className="dl-item-meta tabular">
                    {isReady ? (
                      <span className="dl-status-pill is-ready">
                        <CheckCircle2 size={12} />
                        Offline Ready
                      </span>
                    ) : isDownloading ? (
                      <span className="dl-status-pill is-busy">
                        <Loader2 size={12} className="spin" />
                        Downloading {item.progress}%
                      </span>
                    ) : item.status === 'error' ? (
                      <span className="dl-status-pill is-error">
                        <AlertCircle size={12} />
                        {item.errorMessage || 'Download failed'}
                      </span>
                    ) : (
                      <span className="dl-status-pill is-saved">
                        <FileVideo size={12} />
                        Saved to Queue
                      </span>
                    )}
                    {item.sizeBytes > 0 ? <span>{formatBytes(item.sizeBytes)}</span> : null}
                    {item.movie.year ? <span>· {item.movie.year}</span> : null}
                  </div>

                  {isDownloading ? (
                    <div className="dl-progress-track" aria-label={`Download progress ${item.progress}%`}>
                      <div className="dl-progress-fill" style={{ width: `${Math.max(4, item.progress)}%` }} />
                    </div>
                  ) : null}
                </div>

                <div className="dl-row-actions">
                  {isReady ? (
                    <>
                      <button
                        type="button"
                        className="nf-play-btn dl-row-btn"
                        onClick={() => handlePlayOffline(item)}
                      >
                        <Play size={14} fill="currentColor" />
                        <span>Play Offline</span>
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Save ${item.movie.title} to device`}
                        title="Save video file to device"
                        onClick={() => handleExportToDisk(item)}
                      >
                        <Download size={16} />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="nf-play-btn dl-row-btn"
                        disabled={isDownloading}
                        onClick={() => onOpenStream(item.movie)}
                      >
                        <Play size={14} fill="currentColor" />
                        <span>Watch</span>
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Attach offline video file for ${item.movie.title}`}
                        title="Attach local video for offline playback"
                        onClick={() => triggerFilePicker(item)}
                      >
                        <Upload size={15} />
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    className="icon-btn dl-remove-btn"
                    aria-label={`Remove ${item.movie.title} from downloads`}
                    title="Remove download"
                    onClick={() => onRemoveDownload(item.key)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {offlinePlayback ? (
        <div
          className="modal-backdrop live-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Offline playback: ${offlinePlayback.item.movie.title}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOfflinePlayback(null);
          }}
        >
          <div className="live-modal dl-player-modal">
            <div className="live-modal-top">
              <div className="live-modal-titles">
                <div className="live-modal-title-row">
                  <h2>{offlinePlayback.item.movie.title}</h2>
                  <span className="dl-status-pill is-ready">
                    <CheckCircle2 size={12} />
                    Offline
                  </span>
                </div>
                {offlinePlayback.item.season && offlinePlayback.item.episode ? (
                  <div className="live-modal-sub tabular">
                    S{offlinePlayback.item.season}:E{offlinePlayback.item.episode}
                    {offlinePlayback.item.episodeName ? ` · ${offlinePlayback.item.episodeName}` : ''}
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close offline player"
                onClick={() => setOfflinePlayback(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="live-player-stage">
              <video
                src={offlinePlayback.objectUrl}
                controls
                autoPlay
                playsInline
                className="live-video"
              />
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
