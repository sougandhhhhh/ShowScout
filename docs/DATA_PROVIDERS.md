# Data providers

## Current

- `demo`: deterministic Kochi/Ernakulam seed data. Each record retains `demo` source metadata.
- `osm`: directory adapter boundary for public cinema locations. OSM attribution is required when the adapter is enabled.
- `tmdb`: metadata adapter boundary. Production use requires the owner to obtain a TMDB key and follow TMDB attribution/terms.
- `booking-provider-stub`: deep-link capability only. It contains no scraping or private API access.

## Rules

ShowScout never fabricates live availability, prices, or seats. A missing field renders as unavailable.

## Live collectors

- **District** (`DISTRICT_METHOD=live`): reads the public server-rendered cinema pages; its robots.txt allows those paths. The collector reads one page per cinema with a delay between requests.
- **BookMyShow** (`BMS_METHOD=live`): reads the public server-rendered city listing and cinema showtime pages (`/explore/movies-<city>`, `/cinemas/<city>/<slug>/buytickets/<VENUE>/<YYYYMMDD>`), parsing the `window.__INITIAL_STATE__` payload for movie, language, format, time and lowest price. BookMyShow's CDN sometimes answers non-browser clients with a Cloudflare challenge; a challenged page is skipped and recorded on the run, and the collector never retries a block, rotates identity or solves a challenge. Where no page is readable the run fails with that reason and nothing is invented.

Both collectors only read pages a normal visitor can open, honour robots.txt, space their requests and stop at the first block. An authorized partner feed can still be plugged into the `json` methods.

The operator portal is the intended free route to live data: theatre owners can submit schedules, price tiers, and availability through a form, CSV paste, or an authenticated push feed.
