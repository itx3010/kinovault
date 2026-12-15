import { useEffect, useRef, useState } from 'react';
import { Film } from 'lucide-react';

interface PosterImageProps {
  src: string | null | undefined;
  title: string;
  year?: number | null;
  className?: string;
  eager?: boolean;
}

export function PosterImage({
  src,
  title,
  year,
  className = 'poster-img',
  eager = false
}: PosterImageProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setFailed(false);
    const el = imgRef.current;
    if (src && el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [src]);

  if (!src || failed) {
    return (
      <div className="poster-fallback" aria-label={title}>
        <Film size={20} strokeWidth={1.75} aria-hidden="true" />
        <div className="poster-fallback-body">
          <div className="poster-fallback-title">{title}</div>
          {year ? <div className="card-year tabular">{year}</div> : null}
        </div>
      </div>
    );
  }

  return (
    <span className={`poster-shell${loaded ? ' is-loaded' : ''}`}>
      {!loaded ? <span className="poster-shimmer" aria-hidden="true" /> : null}
      <img
        ref={imgRef}
        src={src}
        alt={title}
        className={`${className} poster-fade${loaded ? ' is-loaded' : ''}`}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
      />
    </span>
  );
}
