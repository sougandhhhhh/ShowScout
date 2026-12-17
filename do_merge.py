import json
from datetime import datetime, timezone

# Load existing data
with open('showscout_data.json', encoding='utf-8') as f:
    existing = json.load(f)

# Load fresh scrape output
with open('scraper/output/kerala_bms_district_2026-12-17.json', encoding='utf-8') as f:
    fresh = json.load(f)

# Index existing movies by ID (preserve these with cast_crew/release_date intact)
existing_movies = {m.get('movie_id'): m for m in existing.get('movies', []) if m.get('movie_id')}
existing_movie_ids = set(existing_movies.keys())

# Index existing theatres by ID
existing_theatres = {t.get('theatre_id'): t for t in existing.get('theatres', []) if t.get('theatre_id')}
existing_theatre_ids = set(existing_theatres.keys())

# Index existing cities by slug
existing_cities = {c.get('city_slug'): c for c in existing.get('cities', []) if c.get('city_slug')}

# Index existing showtimes by show_id
existing_showtimes = {s.get('show_id'): s for s in existing.get('showtimes', []) if s.get('show_id')}
existing_show_ids = set(existing_showtimes.keys())

print(f'Existing: {len(existing_cities)} cities, {len(existing_theatres)} theatres, {len(existing_movies)} movies, {len(existing_showtimes)} showtimes')

# === MERGE MOVIES ===
merged_movies = list(existing.get('movies', []))  # Start with all existing (preserve cast_crew/release_date)
new_movies_added = 0
for m in fresh.get('movies', []):
    mid = m.get('movie_id')
    if mid and mid not in existing_movie_ids:
        # New movie - add it (it has cast_crew from IMDb/TMDB, which is fine for new movies)
        merged_movies.append(m)
        existing_movie_ids.add(mid)
        new_movies_added += 1

print(f'New movies added: {new_movies_added}')
print(f'Total movies: {len(merged_movies)}')

# === MERGE THEATRES ===
merged_theatres = list(existing.get('theatres', []))  # All existing (377) is superset
new_theatres_added = 0
for t in fresh.get('theatres', []):
    tid = t.get('theatre_id')
    if tid and tid not in existing_theatre_ids:
        merged_theatres.append(t)
        existing_theatre_ids.add(tid)
        new_theatres_added += 1

print(f'New theatres added: {new_theatres_added}')
print(f'Total theatres: {len(merged_theatres)}')

# === MERGE CITIES ===
merged_cities = list(existing.get('cities', []))  # All existing (81) is superset
new_cities_added = 0
for c in fresh.get('cities', []):
    slug = c.get('city_slug')
    if slug and slug not in set(c.get('city_slug') for c in existing_cities.values()):
        merged_cities.append(c)
        new_cities_added += 1

print(f'New cities added: {new_cities_added}')
print(f'Total cities: {len(merged_cities)}')

# === MERGE SHOWTIMES ===
merged_showtimes = list(existing.get('showtimes', []))  # Start with all existing
new_showtimes_added = 0
for s in fresh.get('showtimes', []):
    sid = s.get('show_id')
    if sid and sid not in existing_show_ids:
        merged_showtimes.append(s)
        existing_show_ids.add(sid)
        new_showtimes_added += 1

print(f'New showtimes added: {new_showtimes_added}')
print(f'Total showtimes: {len(merged_showtimes)}')

# === BUILD FINAL PAYLOAD ===
final_payload = {
    "generated_at": datetime.now(timezone.utc).isoformat(),
    "cities": merged_cities,
    "theatres": merged_theatres,
    "movies": merged_movies,
    "showtimes": merged_showtimes,
}

# Validate counts
print()
print('=== FINAL MERGED DATA ===')
print(f'Cities: {len(merged_cities)}')
print(f'Theatres: {len(merged_theatres)}')
print(f'Movies: {len(merged_movies)}')
print(f'Showtimes: {len(merged_showtimes)}')

# Verify existing movies still have cast_crew and release_date
movies_with_cast = sum(1 for m in merged_movies if m.get('cast_crew'))
movies_with_release = sum(1 for m in merged_movies if m.get('release_date'))
print(f'Movies with cast_crew: {movies_with_cast}/{len(merged_movies)}')
print(f'Movies with release_date: {movies_with_release}/{len(merged_movies)}')

# Write to a temp file first for validation
output_path = 'showscout_data_merged.json'
with open(output_path, 'w', encoding='utf-8') as f:
    json.dump(final_payload, f, indent=2, ensure_ascii=False)

print(f'\nWritten to {output_path}')
