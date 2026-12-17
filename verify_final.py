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
cities = d.get('cities', [])
districts = set(c.get('district') for c in cities if c.get('district'))
print('Districts: %d - %s' % (len(districts), sorted(districts)))
showtimes = d.get('showtimes', [])
date_counts = Counter(s.get('date') for s in showtimes if s.get('date'))
print('Showtimes by date: %s' % dict(sorted(date_counts.items())))

# Verify no push happened
import subprocess
result = subprocess.run(['git', 'status', '--porcelain'], capture_output=True, text=True)
print()
print('=== GIT STATUS ===')
print(result.stdout if result.stdout else 'Clean - no changes staged')
