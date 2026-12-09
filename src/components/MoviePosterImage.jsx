import React, { useEffect, useMemo, useState } from 'react';
import { createMoviePosterDataUri } from '../moviePoster.js';

export function MoviePosterImage({ movie, className, loading = 'lazy' }) {
  const [failed, setFailed] = useState(false);
  const fallback = useMemo(() => createMoviePosterDataUri(movie), [movie?.title, movie?.language, movie?.languages]);

  useEffect(() => {
    setFailed(false);
  }, [movie?.posterUrl, movie?.title]);

  return (
    <img
      className={className}
      src={movie?.posterUrl && !failed ? movie.posterUrl : fallback}
      alt={`Poster for ${movie?.title ?? 'film'}`}
      width="300"
      height="450"
      loading={loading}
      onError={() => setFailed(true)}
    />
  );
}
