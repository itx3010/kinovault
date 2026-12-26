import type { CSSProperties } from 'react';

interface ProfileAvatarProps {
  avatarId: string;
  color: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  isKids?: boolean;
  className?: string;
}

function AvatarIllustration({ avatarId }: { avatarId: string }) {
  switch (avatarId) {
    case 'cinema':
    case 'bolt':
      return (
        <svg viewBox="0 0 120 120" className="nf-avatar-svg" aria-hidden="true">
          <defs>
            <linearGradient id="av-visor" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.96" />
              <stop offset="100%" stopColor="#dbeafe" stopOpacity="0.88" />
            </linearGradient>
          </defs>
          <rect x="20" y="38" width="80" height="26" rx="13" fill="url(#av-visor)" />
          <rect x="26" y="43" width="68" height="16" rx="8" fill="#0d111d" fillOpacity="0.86" />
          <path d="M33 49 L49 49" stroke="#38bdf8" strokeWidth="4.5" strokeLinecap="round" />
          <path d="M71 49 L87 49" stroke="#38bdf8" strokeWidth="4.5" strokeLinecap="round" />
          <path d="M46 80 Q60 91 74 80" fill="none" stroke="#ffffff" strokeWidth="6" strokeLinecap="round" />
        </svg>
      );

    case 'star':
      return (
        <svg viewBox="0 0 120 120" className="nf-avatar-svg" aria-hidden="true">
          <circle cx="38" cy="48" r="7.5" fill="#ffffff" />
          <circle cx="82" cy="48" r="7.5" fill="#ffffff" />
          <circle cx="40.5" cy="46" r="2.5" fill="#0b0b0f" fillOpacity="0.35" />
          <circle cx="84.5" cy="46" r="2.5" fill="#0b0b0f" fillOpacity="0.35" />
          <circle cx="26" cy="60" r="6" fill="#ffffff" fillOpacity="0.22" />
          <circle cx="94" cy="60" r="6" fill="#ffffff" fillOpacity="0.22" />
          <path d="M42 69 Q60 88 78 69" fill="none" stroke="#ffffff" strokeWidth="6.5" strokeLinecap="round" />
          <path
            d="M90 18 L92.8 25.2 L100 28 L92.8 30.8 L90 38 L87.2 30.8 L80 28 L87.2 25.2 Z"
            fill="#fde047"
          />
          <path
            d="M27 22 L28.7 26.3 L33 28 L28.7 29.7 L27 34 L25.3 29.7 L21 28 L25.3 26.3 Z"
            fill="#ffffff"
            fillOpacity="0.85"
          />
        </svg>
      );

    case 'cat':
      return (
        <svg viewBox="0 0 120 120" className="nf-avatar-svg" aria-hidden="true">
          <path d="M26 42 L34 20 L50 34 Z" fill="#ffffff" fillOpacity="0.26" />
          <path d="M94 42 L86 20 L70 34 Z" fill="#ffffff" fillOpacity="0.26" />
          <circle cx="40" cy="54" r="7" fill="#ffffff" />
          <circle cx="80" cy="54" r="7" fill="#ffffff" />
          <polygon points="60,67 54,60 66,60" fill="#ffffff" fillOpacity="0.9" />
          <path d="M48 73 Q54 81 60 73 Q66 81 72 73" fill="none" stroke="#ffffff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M18 64 L32 66 M18 73 L32 72 M102 64 L88 66 M102 73 L88 72" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="3.5" strokeLinecap="round" />
        </svg>
      );

    case 'ghost':
      return (
        <svg viewBox="0 0 120 120" className="nf-avatar-svg" aria-hidden="true">
          <path
            d="M30 88 L30 54 C30 34 43 22 60 22 C77 22 90 34 90 54 L90 88 C84 82 78 82 72 88 C66 94 54 94 48 88 C42 82 36 82 30 88 Z"
            fill="#ffffff"
            fillOpacity="0.2"
          />
          <ellipse cx="46" cy="54" rx="6.5" ry="9" fill="#ffffff" />
          <ellipse cx="74" cy="54" rx="6.5" ry="9" fill="#ffffff" />
          <circle cx="60" cy="73" r="5" fill="#ffffff" fillOpacity="0.9" />
        </svg>
      );

    case 'crown':
      return (
        <svg viewBox="0 0 120 120" className="nf-avatar-svg" aria-hidden="true">
          <path
            d="M28 40 L34 20 L50 32 L60 16 L70 32 L86 20 L92 40 Z"
            fill="#fde047"
          />
          <rect x="28" y="40" width="64" height="6" rx="3" fill="#facc15" />
          <circle cx="42" cy="64" r="6.5" fill="#ffffff" />
          <circle cx="78" cy="64" r="6.5" fill="#ffffff" />
          <path d="M44 82 Q60 93 76 82" fill="none" stroke="#ffffff" strokeWidth="6" strokeLinecap="round" />
        </svg>
      );

    case 'mask':
      return (
        <svg viewBox="0 0 120 120" className="nf-avatar-svg" aria-hidden="true">
          <path
            d="M22 48 C22 36 38 34 60 40 C82 34 98 36 98 48 C98 64 82 68 68 62 C63 60 57 60 52 62 C38 68 22 64 22 48 Z"
            fill="#0b0b0f"
            fillOpacity="0.55"
          />
          <path d="M35 49 Q43 43 51 49 Q43 55 35 49 Z" fill="#ffffff" />
          <path d="M69 49 Q77 43 85 49 Q77 55 69 49 Z" fill="#ffffff" />
          <path d="M46 80 Q60 88 74 78" fill="none" stroke="#ffffff" strokeWidth="5.5" strokeLinecap="round" />
        </svg>
      );

    case 'smile':
    default:
      return (
        <svg viewBox="0 0 120 120" className="nf-avatar-svg" aria-hidden="true">
          <circle cx="38" cy="48" r="7.5" fill="#ffffff" />
          <circle cx="82" cy="48" r="7.5" fill="#ffffff" />
          <path
            d="M34 68 C43 84 77 84 86 66"
            fill="none"
            stroke="#ffffff"
            strokeWidth="7.5"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

export function ProfileAvatar({
  avatarId,
  color,
  size = 'md',
  isKids = false,
  className = ''
}: ProfileAvatarProps) {
  const style = { '--profile-bg': color } as CSSProperties;

  return (
    <span className={`nf-profile-avatar is-${size}${className ? ` ${className}` : ''}`} style={style}>
      <span className="nf-profile-avatar-glow" aria-hidden="true" />
      <AvatarIllustration avatarId={avatarId} />
      {isKids && size === 'lg' ? <span className="nf-profile-kids-tag">KIDS</span> : null}
    </span>
  );
}
