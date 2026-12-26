import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent as ReactMouseEvent } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { PROFILE_AVATAR_IDS, PROFILE_COLORS } from '../storage';
import type { UserProfile } from '../types';
import { ProfileAvatar } from './ProfileAvatar';
import { applyCardTilt, resetCardTilt } from './useInteractiveRow';

interface ProfilePickerProps {
  profiles: UserProfile[];
  activeProfileId: string;
  initialManage?: boolean;
  canClose?: boolean;
  onSelectProfile: (profile: UserProfile) => void;
  onCreateProfile: (input: { name: string; avatarId: string; color: string; isKids: boolean }) => void;
  onUpdateProfile: (id: string, patch: { name: string; avatarId: string; color: string; isKids: boolean }) => void;
  onDeleteProfile: (id: string) => void;
  onClose?: () => void;
}

type EditorMode =
  | { kind: 'closed' }
  | { kind: 'add' }
  | { kind: 'edit'; profile: UserProfile };

interface LaunchingState {
  profile: UserProfile;
  fromX: number;
  fromY: number;
  phase: 'start' | 'center' | 'fade';
}

const CENTER_HOLD_MS = 580;
const FADE_OUT_MS = 460;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function ProfilePicker({
  profiles,
  activeProfileId,
  initialManage = false,
  canClose = false,
  onSelectProfile,
  onCreateProfile,
  onUpdateProfile,
  onDeleteProfile,
  onClose
}: ProfilePickerProps) {
  const [manageMode, setManageMode] = useState(initialManage);
  const [editor, setEditor] = useState<EditorMode>({ kind: 'closed' });
  const [hoveredColor, setHoveredColor] = useState<string | null>(null);
  const [launching, setLaunching] = useState<LaunchingState | null>(null);
  const [exiting, setExiting] = useState(false);

  const [draftName, setDraftName] = useState('');
  const [draftAvatar, setDraftAvatar] = useState<string>('smile');
  const [draftColor, setDraftColor] = useState<string>(PROFILE_COLORS[0]);
  const [draftKids, setDraftKids] = useState(false);

  const rafRef = useRef<number | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const doneTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
      if (doneTimerRef.current !== null) window.clearTimeout(doneTimerRef.current);
    };
  }, []);

  const triggerClose = useCallback(() => {
    if (!canClose || !onClose || exiting || launching) return;
    if (prefersReducedMotion()) {
      onClose();
      return;
    }
    setExiting(true);
    doneTimerRef.current = window.setTimeout(() => {
      onClose();
    }, 260);
  }, [canClose, onClose, exiting, launching]);

  const triggerSelectProfile = useCallback(
    (profile: UserProfile, e: ReactMouseEvent<HTMLButtonElement>) => {
      if (launching || exiting) return;
      if (prefersReducedMotion()) {
        onSelectProfile(profile);
        return;
      }

      const tile = (e.currentTarget.querySelector('.nf-profile-tile') as HTMLElement | null) || e.currentTarget;
      const rect = tile.getBoundingClientRect();
      const fromX = Math.round(rect.left + rect.width / 2 - window.innerWidth / 2);
      const fromY = Math.round(rect.top + rect.height / 2 - window.innerHeight / 2);

      setHoveredColor(profile.color);
      setLaunching({ profile, fromX, fromY, phase: 'start' });

      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = window.requestAnimationFrame(() => {
          setLaunching((prev) => (prev ? { ...prev, phase: 'center' } : null));
        });
      });

      holdTimerRef.current = window.setTimeout(() => {
        setLaunching((prev) => (prev ? { ...prev, phase: 'fade' } : null));
        setExiting(true);
        doneTimerRef.current = window.setTimeout(() => {
          onSelectProfile(profile);
        }, FADE_OUT_MS);
      }, CENTER_HOLD_MS);
    },
    [launching, exiting, onSelectProfile]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editor.kind !== 'closed') {
          setEditor({ kind: 'closed' });
        } else {
          triggerClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editor.kind, triggerClose]);

  const openAdd = () => {
    setDraftName('');
    setDraftAvatar(PROFILE_AVATAR_IDS[profiles.length % PROFILE_AVATAR_IDS.length]);
    setDraftColor(PROFILE_COLORS[profiles.length % PROFILE_COLORS.length]);
    setDraftKids(false);
    setEditor({ kind: 'add' });
  };

  const openEdit = (profile: UserProfile) => {
    setDraftName(profile.name);
    setDraftAvatar(profile.avatarId);
    setDraftColor(profile.color);
    setDraftKids(Boolean(profile.isKids));
    setEditor({ kind: 'edit', profile });
  };

  const handleSubmitEditor = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draftName.trim();
    if (!clean) return;
    if (editor.kind === 'add') {
      onCreateProfile({ name: clean, avatarId: draftAvatar, color: draftColor, isKids: draftKids });
    } else if (editor.kind === 'edit') {
      onUpdateProfile(editor.profile.id, {
        name: clean,
        avatarId: draftAvatar,
        color: draftColor,
        isKids: draftKids
      });
    }
    setEditor({ kind: 'closed' });
  };

  const gateStyle = {
    '--gate-glow': hoveredColor || launching?.profile.color || '#e50914'
  } as CSSProperties;

  return (
    <div
      className={`nf-profile-gate${launching ? ' is-entering' : ''}${exiting ? ' is-exiting' : ''}`}
      style={gateStyle}
      role="dialog"
      aria-modal="true"
      aria-label="Choose profile"
    >
      <div className="nf-profile-ambient" aria-hidden="true" />

      <div className="nf-profile-topbar">
        <span className="nf-logo nf-profile-brand">101</span>
        {canClose && onClose && !launching ? (
          <button
            type="button"
            className="icon-btn nf-profile-close"
            aria-label="Close profile picker"
            title="Close (Esc)"
            onClick={triggerClose}
          >
            <X size={18} />
          </button>
        ) : null}
      </div>

      {launching ? (
        <div
          className={`nf-profile-launch is-${launching.phase}`}
          style={
            {
              '--launch-x': `${launching.fromX}px`,
              '--launch-y': `${launching.fromY}px`,
              '--profile-accent': launching.profile.color
            } as CSSProperties
          }
          aria-hidden="true"
        >
          <div className="nf-profile-launch-aura" />
          <div className="nf-profile-launch-tile">
            <ProfileAvatar
              avatarId={launching.profile.avatarId}
              color={launching.profile.color}
              size="lg"
              isKids={Boolean(launching.profile.isKids)}
            />
          </div>
          <span className="nf-profile-launch-name">{launching.profile.name}</span>
        </div>
      ) : null}

      {editor.kind !== 'closed' ? (
        <form className="nf-profile-editor" onSubmit={handleSubmitEditor}>
          <div className="nf-profile-editor-head">
            <h1 className="nf-profile-heading">
              {editor.kind === 'add' ? 'Add Profile' : 'Edit Profile'}
            </h1>
            <p className="nf-profile-sub">
              Each profile keeps its own My List, Continue Watching, Live favorites, and Downloads.
            </p>
          </div>

          <div className="nf-profile-editor-grid">
            <div className="nf-profile-editor-preview">
              <ProfileAvatar avatarId={draftAvatar} color={draftColor} size="lg" isKids={draftKids} />
              <span className="nf-profile-preview-name">{draftName.trim() || 'New Profile'}</span>
            </div>

            <div className="nf-profile-editor-fields">
              <label className="nf-profile-field">
                <span>Profile name</span>
                <input
                  type="text"
                  maxLength={24}
                  autoFocus
                  required
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="Enter a name"
                />
              </label>

              <div className="nf-profile-field">
                <span>Character</span>
                <div className="nf-profile-avatar-grid">
                  {PROFILE_AVATAR_IDS.map((id) => (
                    <button
                      key={id}
                      type="button"
                      className={`nf-profile-pick-btn${draftAvatar === id ? ' active' : ''}`}
                      aria-label={`Choose ${id} avatar`}
                      aria-pressed={draftAvatar === id}
                      onClick={() => setDraftAvatar(id)}
                    >
                      <ProfileAvatar avatarId={id} color={draftColor} size="sm" />
                    </button>
                  ))}
                </div>
              </div>

              <div className="nf-profile-field">
                <span>Color</span>
                <div className="nf-profile-color-grid">
                  {PROFILE_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      className={`nf-profile-color-btn${draftColor === hex ? ' active' : ''}`}
                      style={{ backgroundColor: hex }}
                      aria-label={`Choose color ${hex}`}
                      aria-pressed={draftColor === hex}
                      onClick={() => setDraftColor(hex)}
                    >
                      {draftColor === hex ? <Check size={14} /> : null}
                    </button>
                  ))}
                </div>
              </div>

              <label className="nf-profile-kids-toggle">
                <input
                  type="checkbox"
                  checked={draftKids}
                  onChange={(e) => setDraftKids(e.target.checked)}
                />
                <span>
                  <strong>Kids Profile</strong>
                  <small>Marks the header with a KIDS badge and keeps its own separate watchlist.</small>
                </span>
              </label>
            </div>
          </div>

          <div className="nf-profile-editor-actions">
            <button type="submit" className="nf-play-btn" disabled={!draftName.trim()}>
              Save Profile
            </button>
            <button
              type="button"
              className="nf-ghost-btn"
              onClick={() => setEditor({ kind: 'closed' })}
            >
              Cancel
            </button>
            {editor.kind === 'edit' && profiles.length > 1 ? (
              <button
                type="button"
                className="nf-profile-delete-btn"
                onClick={() => {
                  onDeleteProfile(editor.profile.id);
                  setEditor({ kind: 'closed' });
                }}
              >
                <Trash2 size={15} />
                Delete Profile
              </button>
            ) : null}
          </div>
        </form>
      ) : (
        <div className="nf-profile-center">
          <div className="nf-profile-header-block">
            <h1 className="nf-profile-heading">
              {manageMode ? 'Manage Profiles' : "Who's watching?"}
            </h1>
            {manageMode ? (
              <p className="nf-profile-sub">Select a profile to customize its avatar, color, or name.</p>
            ) : null}
          </div>

          <div className="nf-profile-list">
            {profiles.map((profile, idx) => {
              const isActive = profile.id === activeProfileId;
              const isSelected = launching?.profile.id === profile.id;
              const isDimmed = Boolean(launching && !isSelected);
              const cardStyle = {
                '--card-index': idx,
                '--profile-accent': profile.color
              } as CSSProperties;

              return (
                <button
                  key={profile.id}
                  type="button"
                  style={cardStyle}
                  disabled={Boolean(launching)}
                  className={`nf-profile-card${isActive && !manageMode ? ' is-current' : ''}${isSelected ? ' is-hidden-for-launch' : ''}${isDimmed ? ' is-dimmed' : ''}`}
                  onMouseEnter={() => setHoveredColor(profile.color)}
                  onMouseLeave={() => setHoveredColor(null)}
                  onFocus={() => setHoveredColor(profile.color)}
                  onPointerMove={(e) => applyCardTilt(e, 5.5)}
                  onPointerLeave={resetCardTilt}
                  onClick={(e) => {
                    if (manageMode) openEdit(profile);
                    else triggerSelectProfile(profile, e);
                  }}
                >
                  <span className="nf-profile-tile nf-tilt-card">
                    <span className="nf-profile-tile-glow" aria-hidden="true" />
                    <ProfileAvatar
                      avatarId={profile.avatarId}
                      color={profile.color}
                      size="lg"
                      isKids={Boolean(profile.isKids)}
                    />
                    <span className="nf-tile-sheen" aria-hidden="true" />
                    {manageMode ? (
                      <span className="nf-profile-edit-overlay" aria-hidden="true">
                        <span className="nf-profile-edit-circle">
                          <Pencil size={20} />
                        </span>
                      </span>
                    ) : null}
                  </span>
                  <span className="nf-profile-name-row">
                    {isActive && !manageMode && !launching ? (
                      <span className="nf-profile-active-dot" aria-hidden="true" />
                    ) : null}
                    <span className="nf-profile-name">{profile.name}</span>
                  </span>
                </button>
              );
            })}

            {profiles.length < 5 ? (
              <button
                type="button"
                style={{ '--card-index': profiles.length } as CSSProperties}
                disabled={Boolean(launching)}
                className={`nf-profile-card is-add${launching ? ' is-dimmed' : ''}`}
                onClick={openAdd}
              >
                <span className="nf-profile-tile is-add-tile">
                  <Plus size={42} strokeWidth={1.6} />
                </span>
                <span className="nf-profile-name-row">
                  <span className="nf-profile-name">Add Profile</span>
                </span>
              </button>
            ) : null}
          </div>

          <div className="nf-profile-footer">
            <button
              type="button"
              className={`nf-profile-manage-btn${manageMode ? ' is-done' : ''}`}
              disabled={Boolean(launching)}
              onClick={() => setManageMode((prev) => !prev)}
            >
              {manageMode ? 'Done' : 'Manage Profiles'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
