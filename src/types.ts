export type MovieSource = 'apple' | 'imdb' | 'tmdb';
export type MediaType = 'movie' | 'tv';
export type Top10Range = 'day' | 'week';
export type PlaybackType = 'embed' | 'trailer' | 'external';
export type CatalogTab = 'home' | 'tv' | 'movies' | 'new' | 'mylist';

export interface MovieSummary {
  id: string;
  source: MovieSource;
  mediaType?: MediaType;
  playable: boolean;
  playbackType: PlaybackType;
  title: string;
  year: number | null;
  releaseDate?: string | null;
  newEpisodes?: boolean;
  director: string;
  genres: string[];
  summary: string;
  posterUrl: string | null;
  backdropUrl?: string | null;
  rating: number | null;
  tmdbScore?: number | null;
  runtimeMinutes: number | null;
  price?: string | null;
  trailerUrl?: string | null;
  externalUrl?: string | null;
}

export interface VideoStream {
  label: string;
  url: string;
  format: string;
  width: number | null;
  height: number | null;
  sizeBytes: number;
  durationSeconds: number;
}

export interface SubtitleTrack {
  label: string;
  lang: string;
  format: string;
  url: string;
}

export interface SeasonSummary {
  seasonNumber: number;
  name: string;
  episodeCount: number;
}

export interface MovieDetail extends MovieSummary {
  contentRating?: string | null;
  cast?: string[];
  youtubeKey?: string | null;
  numberOfSeasons?: number | null;
  seasons?: SeasonSummary[];
  streams: VideoStream[];
  subtitles: SubtitleTrack[];
  related: MovieSummary[];
}

export interface GenreItem {
  id: string;
  label: string;
}

export interface TmdbFilterItem {
  id: string;
  label: string;
  mediaType: 'all' | 'movie' | 'tv';
  genreId: number | null;
}

export interface GenresResponse {
  releases: GenreItem[];
  tmdb: TmdbFilterItem[];
}

export interface MovieListResponse {
  provider: string;
  genre?: string;
  genreLabel?: string;
  query?: string;
  page?: number;
  total: number;
  totalPages?: number;
  movies: MovieSummary[];
}

export interface Top10Response {
  provider: string;
  type: MediaType;
  range: Top10Range;
  fetchedAt: number;
  movies: MovieSummary[];
}

export interface ProviderStatus {
  releasesProvider: {
    id: string;
    name: string;
    mode: string;
    active: boolean;
  };
  tmdbConfigured: boolean;
  playerBaseUrl: string;
}

export interface ImdbResolveResult {
  imdbId: string;
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  year: number | null;
  overview: string;
  posterUrl: string | null;
  rating: number | null;
  playerBaseUrl: string;
}

export interface ResolvedServerEntry {
  name: string;
  url: string;
  referrer: ReferrerPolicy;
  sandbox?: boolean;
}

export interface PlayerResolveResponse {
  configSource: string;
  type: MediaType;
  id: string;
  season: number;
  episode: number;
  servers: ResolvedServerEntry[];
  backups: ResolvedServerEntry[];
}

export interface WatchProgress {
  movie: MovieSummary;
  currentTime: number;
  duration: number;
  updatedAt: number;
  season?: number;
  episode?: number;
}
