import json
import sys
import os
from pathlib import Path

scraper_dir = Path(__file__).resolve().parent / "scraper"
sys.path.insert(0, str(scraper_dir))

# Load TMDB env from scraper/.env
from dotenv import load_dotenv
load_dotenv(scraper_dir / ".env")

from tmdb_enricher import enrich_movies_with_tmdb

# Load existing data
with open('showscout_data.json', encoding='utf-8') as f:
    data = json.load(f)

movies = data.get('movies', [])
print(f'Total movies: {len(movies)}')

# Snapshot existing cast_crew and release_date for ALL movies (to preserve)
existing_data = {}
for m in movies:
    mid = m.get('movie_id')
    existing_data[mid] = {
        'cast_crew': m.get('cast_crew'),
        'release_date': m.get('release_date'),
    }

# Find movies missing tmdb_id
missing_tmdb = [m for m in movies if not m.get('tmdb_id')]
print(f'Movies missing tmdb_id: {len(missing_tmdb)}')
for m in missing_tmdb:
    print(f'  - {m.get("title")} ({m.get("movie_id")})')

# Find movies missing cast_crew
missing_cast = [m for m in movies if not m.get('cast_crew')]
print(f'Movies missing cast_crew: {len(missing_cast)}')

if missing_tmdb:
    matched, unmatched = enrich_movies_with_tmdb(missing_tmdb, api_key=os.getenv('TMDB_API_KEY'))
    print(f'TMDB enrichment: matched={matched}, unmatched={unmatched}')
    
    # Restore existing cast_crew and release_date (TMDB must not overwrite them)
    restored = 0
    for m in missing_tmdb:
        mid = m.get('movie_id')
        if mid in existing_data:
            orig = existing_data[mid]
            if orig['cast_crew']:
                m['cast_crew'] = orig['cast_crew']
                restored += 1
            if orig['release_date']:
                m['release_date'] = orig['release_date']
                restored += 1
    print(f'Preserved {restored} original fields (cast_crew/release_date)')

    # Save back
    with open('showscout_data.json', 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    print('Saved updated showscout_data.json')
else:
    print('All movies already have tmdb_id - no enrichment needed')

# Final verification
print()
print('=== FINAL VERIFICATION ===')
print(f'Movies with cast_crew: {sum(1 for m in movies if m.get("cast_crew"))}/{len(movies)}')
print(f'Movies with release_date: {sum(1 for m in movies if m.get("release_date"))}/{len(movies)}')
print(f'Movies with tmdb_id: {sum(1 for m in movies if m.get("tmdb_id"))}/{len(movies)}')
