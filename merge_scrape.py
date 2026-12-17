import json
from datetime import datetime, timezone

# Load existing data
with open('showscout_data.json', encoding='utf-8') as f:
    existing = json.load(f)

# Load fresh scrape output
with open('scraper/output/kerala_bms_district_2026-12-17.json', encoding='utf-8') as f:
    fresh = json.load(f)

print('=== EXISTING DATA ===')
print(f'Cities: {len(existing.get("cities", []))}')
print(f'Theatres: {len(existing.get("theatres", []))}')
print(f'Movies: {len(existing.get("movies", []))}')
print(f'Showtimes: {len(existing.get("showtimes", []))}')

print()
print('=== FRESH SCRAPE ===')
print(f'Cities: {len(fresh.get("cities", []))}')
print(f'Theatres: {len(fresh.get("theatres", []))}')
print(f'Movies: {len(fresh.get("movies", []))}')
print(f'Showtimes: {len(fresh.get("showtimes", []))}')

# Index existing movies by ID
existing_movies = {m.get('movie_id'): m for m in existing.get('movies', []) if m.get('movie_id')}
existing_movie_ids = set(existing_movies.keys())
print(f'\nExisting movie IDs: {len(existing_movie_ids)}')

# Index existing theatres by ID
existing_theatres = {t.get('theatre_id'): t for t in existing.get('theatres', []) if t.get('theatre_id')}
existing_theatre_ids = set(existing_theatres.keys())
print(f'Existing theatre IDs: {len(existing_theatre_ids)}')

# Check which fresh movies are new vs existing
fresh_movies = fresh.get('movies', [])
new_movie_ids = set()
for m in fresh_movies:
    mid = m.get('movie_id')
    if mid and mid not in existing_movie_ids:
        new_movie_ids.add(mid)

print(f'Fresh movie IDs: {[m.get("movie_id") for m in fresh_movies]}')
print(f'New movie IDs (not in existing): {new_movie_ids}')

# Check which fresh theatres are new vs existing
fresh_theatres = fresh.get('theatres', [])
new_theatre_ids = set()
for t in fresh_theatres:
    tid = t.get('theatre_id')
    if tid and tid not in existing_theatre_ids:
        new_theatre_ids.add(tid)

print(f'New theatre IDs: {len(new_theatre_ids)}')
print(f'New theatre IDs sample: {list(new_theatre_ids)[:10]}')

# Check which fresh cities are new vs existing
fresh_cities = fresh.get('cities', [])
existing_cities = {c.get('city_slug'): c for c in existing.get('cities', []) if c.get('city_slug')}
new_city_ids = set()
for c in fresh_cities:
    slug = c.get('city_slug')
    if slug and slug not in existing_cities:
        new_city_ids.add(slug)

print(f'New city IDs: {len(new_city_ids)}')
print(f'New city IDs sample: {list(new_city_ids)[:10]}')
