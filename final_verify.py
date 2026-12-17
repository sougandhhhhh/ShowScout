import json
from collections import Counter

d = json.load(open('showscout_data.json', encoding='utf-8'))

print('=== FINAL VERIFIED DATA ===')
print('Cities: %d' % len(d.get('cities', [])))
print('Theatres: %d' % len(d.get('theatres', [])))
print('Movies: %d' % len(d.get('movies', [])))
print('Showtimes: %d' % len(d.get('showtimes', [])))

movies = d.get('movies', [])
print('Movies with cast_crew: %d/%d' % (sum(1 for m in movies if m.get('cast_crew')), len(movies)))
print('Movies with release_date: %d/%d' % (sum(1 for m in movies if m.get('release_date')), len(movies)))
print('Movies with tmdb_id: %d/%d' % (sum(1 for m in movies if m.get('tmdb_id')), len(movies)))

cities = d.get('cities', [])
districts = set(c.get('district') for c in cities if c.get('district'))
print('Districts: %d' % len(districts))

showtimes = d.get('showtimes', [])
date_counts = Counter(s.get('date') for s in showtimes if s.get('date'))
print('Showtimes by date: %s' % dict(sorted(date_counts.items())))

# Check for duplicate movie titles
title_counts = Counter(m.get('title', '').lower() for m in movies)
dups = {t: c for t, c in title_counts.items() if c > 1}
if dups:
    print()
    print('=== DUPLICATE MOVIE TITLES ===')
    for t, c in dups.items():
        print('  "%s": %d times' % (t, c))
        for m in movies:
            if m.get('title', '').lower() == t:
                print('    - %s (%s)' % (m.get('title'), m.get('movie_id')))

# Show the 1 movie missing release_date
missing_release = [m for m in movies if not m.get('release_date')]
if missing_release:
    print()
    print('=== MISSING RELEASE DATE ===')
    for m in missing_release:
        print('  %s (%s)' % (m.get('title'), m.get('movie_id')))

print()
print('Git status check:')
import subprocess
result = subprocess.run(['git', 'status', '--porcelain'], capture_output=True, text=True, cwd='C:\\Users\\kpsou\\OneDrive\\Desktop\\ShowScout v1')
print(result.stdout if result.stdout else 'Clean - no changes staged')
