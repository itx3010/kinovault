import { useEffect, useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { PROFILE_AVATAR_IDS, PROFILE_COLORS } from '../storage';
import type { UserProfile } from '../types';
import { ProfileAvatar } from './ProfileAvatar';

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

  const [draftName, setDraftName] = useState('');
  const [draftAvatar, setDraftAvatar] = useState<string>('smile');
  const [draftColor, setDraftColor] = useState<string>(PROFILE_COLORS[0]);
  const [draftKids, setDraftKids] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editor.kind !== 'closed') {
          setEditor({ kind: 'closed' });
        } else if (canClose && onClose) {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editor.kind, canClose, onClose]);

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

  return (
    <div className="nf-profile-gate" role="dialog" aria-modal="true" aria-label="Choose profile">
      <div className="nf-profile-topbar">
        <span className="nf-logo nf-profile-brand">101</span>
        {canClose && onClose ? (
          <button type="button" className="icon-btn" aria-label="Close profile picker" onClick={onClose}>
            <X size={18} />
          </button>
        ) : null}
      </div>

      {editor.kind !== 'closed' ? (
        <form className="nf-profile-editor" onSubmit={handleSubmitEditor}>
          <h1 className="nf-profile-heading">
            {editor.kind === 'add' ? 'Add Profile' : 'Edit Profile'}
          </h1>
          <p className="nf-profile-sub">
            Each profile keeps its own My List, Continue Watching, Live favorites, and Downloads.
          </p>

          <div className="nf-profile-editor-grid">
            <div className="nf-profile-editor-preview">
              <ProfileAvatar avatarId={draftAvatar} color={draftColor} size="lg" isKids={draftKids} />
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
                <span>Avatar</span>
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
                  <small>Shows family-friendly picks and marks the header with a KIDS badge.</small>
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
          <h1 className="nf-profile-heading">
            {manageMode ? 'Manage Profiles' : "Who's watching?"}
          </h1>

          <div className="nf-profile-list">
            {profiles.map((profile) => {
              const isActive = profile.id === activeProfileId;
              return (
                <button
                  key={profile.id}
                  type="button"
                  className={`nf-profile-card${isActive && !manageMode ? ' is-current' : ''}`}
                  onClick={() => {
                    if (manageMode) openEdit(profile);
                    else onSelectProfile(profile);
                  }}
                >
                  <span className="nf-profile-tile">
                    <ProfileAvatar
                      avatarId={profile.avatarId}
                      color={profile.color}
                      size="lg"
                      isKids={Boolean(profile.isKids)}
                    />
                    {manageMode ? (
                      <span className="nf-profile-edit-overlay" aria-hidden="true">
                        <Pencil size={26} />
                      </span>
                    ) : null}
                  </span>
                  <span className="nf-profile-name">{profile.name}</span>
                </button>
              );
            })}

            {profiles.length < 5 ? (
              <button type="button" className="nf-profile-card is-add" onClick={openAdd}>
                <span className="nf-profile-tile is-add-tile">
                  <Plus size={44} strokeWidth={1.8} />
                </span>
                <span className="nf-profile-name">Add Profile</span>
              </button>
            ) : null}
          </div>

          <div className="nf-profile-footer">
            <button
              type="button"
              className={`nf-profile-manage-btn${manageMode ? ' is-done' : ''}`}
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
