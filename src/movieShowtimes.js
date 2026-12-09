function normalizeTitle(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/\(\s*\d{4}\s*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeLocation(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function findKeralaMovieRecord(records, movie) {
  const title = normalizeTitle(movie?.title);
  if (!title) return null;

  const language = normalizeLocation(movie?.language);
  const matches = records.filter((record) => normalizeTitle(record.title) === title);
  return matches.find((record) => language && normalizeLocation(record.language) === language)
    ?? matches[0]
    ?? null;
}

export function mapKeralaShowtimesToTheatres(showtimes, existingTheatres = []) {
  const dates = [...new Set(showtimes.map((show) => show.showDate).filter(Boolean))].sort();
  const existingByLocation = new Map(
    existingTheatres.map((theatre) => [
      `${normalizeLocation(theatre.district)}|${normalizeLocation(theatre.name)}`,
      theatre,
    ]),
  );
  const grouped = new Map();

  for (const show of showtimes) {
    const key = String(show.theatreId);
    let theatre = grouped.get(key);
    if (!theatre) {
      const existing = existingByLocation.get(
        `${normalizeLocation(show.districtName)}|${normalizeLocation(show.theatreName)}`,
      );
      theatre = {
        ...(existing ?? {}),
        id: existing?.id ?? key,
        name: show.theatreName,
        slug: show.theatreSlug ?? existing?.slug ?? key,
        address: show.theatreAddress ?? existing?.address ?? null,
        district: show.districtName,
        districtSlug: show.districtSlug,
        formats: new Set(),
        soundSystems: new Set(),
        shows: [],
        platforms: new Set(),
        lastUpdatedAt: existing?.lastUpdatedAt ?? null,
      };
      grouped.set(key, theatre);
    }

    theatre.platforms.add(show.platform);
    if (show.format) theatre.formats.add(show.format);
    if (show.soundFormat) theatre.soundSystems.add(show.soundFormat);
    if (show.lastUpdatedAt && (!theatre.lastUpdatedAt || show.lastUpdatedAt > theatre.lastUpdatedAt)) {
      theatre.lastUpdatedAt = show.lastUpdatedAt;
    }

    const time = String(show.showTime ?? '').slice(0, 5);
    theatre.shows.push({
      id: `${show.platform}-${show.id}`,
      movieId: show.movieId,
      theatreId: show.theatreId,
      startsAt: `${show.showDate}T${time}:00+05:30`,
      date: show.showDate,
      time,
      format: show.formatRaw || show.format,
      formatRaw: show.formatRaw || show.format,
      screen: show.screen,
      language: show.language,
      status: 'selling',
      listingStatus: 'active',
      priceFromPaise: show.price == null ? null : Math.round(show.price * 100),
      lowestPrice: show.price,
      currency: show.currency || 'INR',
      availableSeats: null,
      bookingUrl: show.bookingUrl,
      source: show.platform,
      fetchedAt: show.lastUpdatedAt,
      lastUpdatedAt: show.lastUpdatedAt,
      dataQuality: 'live',
    });
  }

  const theatres = [...grouped.values()]
    .map(({ formats, soundSystems, platforms, shows, ...theatre }) => ({
      ...theatre,
      formats: [...formats].sort(),
      soundSystems: [...soundSystems].sort(),
      source: platforms.size > 1 ? 'combined' : [...platforms][0],
      shows: shows.sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return { dates, theatres };
}
