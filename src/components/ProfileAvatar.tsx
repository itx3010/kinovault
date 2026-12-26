import type { CSSProperties } from 'react';
import { Bolt, Cat, Crown, Film, Ghost, Smile, Sparkles, VenetianMask } from 'lucide-react';

interface ProfileAvatarProps {
  avatarId: string;
  color: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  isKids?: boolean;
  className?: string;
}

const ICON_MAP = {
  smile: Smile,
  cinema: Film,
  star: Sparkles,
  bolt: Bolt,
  cat: Cat,
  ghost: Ghost,
  crown: Crown,
  mask: VenetianMask
} as const;

const SIZE_PX: Record<'xs' | 'sm' | 'md' | 'lg', number> = {
  xs: 14,
  sm: 18,
  md: 28,
  lg: 54
};

export function ProfileAvatar({
  avatarId,
  color,
  size = 'md',
  isKids = false,
  className = ''
}: ProfileAvatarProps) {
  const Icon = ICON_MAP[avatarId as keyof typeof ICON_MAP] || Smile;
  const style = { '--profile-bg': color } as CSSProperties;

  return (
    <span className={`nf-profile-avatar is-${size}${className ? ` ${className}` : ''}`} style={style}>
      <Icon size={SIZE_PX[size]} strokeWidth={2.1} aria-hidden="true" />
      {isKids && size === 'lg' ? <span className="nf-profile-kids-tag">KIDS</span> : null}
    </span>
  );
}
