import { useState } from 'react';
import { Film } from 'lucide-react';

interface PosterImageProps {
  src: string | null | undefined;
  title: string;
  year?: number | null;
  className?: string;
}

export function PosterImage({ src, title, year, className = 'poster-img' }: PosterImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="poster-fallback" aria-label={title}>
        <Film size={20} strokeWidth={1.75} />
        <div>
          <div className="poster-fallback-title">{title}</div>
          {year ? <div className="card-year tabular">{year}</div> : null}
        </div>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={title}
      className={className}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}
