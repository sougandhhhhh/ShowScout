# API reference

The local API runs at `http://localhost:8787/api/v1`.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/health` | Health and service timestamp |
| GET | `/regions` | Active rollout regions |
| GET | `/movies` | Movie metadata list |
| GET | `/movies/:slug` | Movie detail |
| GET | `/theatres` | Theatre directory |
| GET | `/locations/search?q=` | Ranked Kerala place search; `localOnly=true` uses the imported gazetteer only |
| GET | `/locations/:locationId` | Resolved district, town, locality, or OSM place |
| GET | `/locations/:locationId/nearby?radius=` | Nearby gazetteer entries |
| GET | `/locations/:locationId/theatres?radius=&sort=` | Verified theatres by physical distance, with automatic radius expansion |
| GET | `/locations/:locationId/showtimes?date=` | Nearby verified-theatre showtimes for today, tomorrow, or a date |
| GET | `/theatres/nearby?lat=&lon=&radius=` | Verified nearby theatres for coordinates |
| GET | `/compare?movie=&region=&sort=` | Core theatre/show/price comparison |
| GET | `/formats` | Screen and audio glossary |
| GET | `/search/suggest?q=` | Movie/theatre typeahead |
| GET | `/theatres/:slug` | Theatre detail with schedule |
| GET | `/shows/:id` | Show, price breakdown, and seat-map placeholder |
| POST | `/feeds/:theatreId/shows` | Validated operator push feed |
| POST | `/community/reports` | Moderated community report submission |
| POST | `/alerts` | Register an opt-in availability/price/reminder alert |
| POST | `/operator/claims` | Queue a theatre claim for verification |
| GET | `/compare/stream` | Freshness SSE stream |
| GET | `/export.json` | Public demo open-data export |
| GET | `/admin/data-quality` | Provider health and coverage summary |
| GET | `/openapi.json` | Small machine-readable API outline |

The compare response includes the selected movie, region, theatres, `valueScore`, and response-level provenance. Each show includes `source`, `lastUpdatedAt`, and `dataQuality`. Production adapters should preserve those fields rather than hiding uncertainty.

Theatre records also expose `locationSource`, `locationVerificationStatus` (`unverified`, `needs_review`, or `verified`), and `lastLocationVerifiedAt`. A map pin is shown only when the coordinates have valid values and all three verification fields establish a verified source. Imported listing coordinates without location provenance remain unpinned; location verification is independent of operator/theatre verification.

Run `npm run locations:audit` to compare the District theatre snapshot with OpenStreetMap Nominatim. Add `-- --source kerala --search-only` to audit the unified BookMyShow + District snapshot without reverse-geocoding each existing point. The read-only audit caches responses under `.cache/`, waits at least 1.1 seconds between requests, and reports missing, duplicate, road-level, distant, ambiguous, and similarly named results. Use `-- --districts kozhikode,thrissur` or `--theatre-id dist-thr-1054725` to narrow the scope, or `--offline` to use cached results only. Add `--apply` only when reviewed results should be persisted: it applies a unique, same-district OSM cinema match, preserves already verified coordinates and original addresses, and leaves uncertain records flagged for review. Unified exports retain verification metadata from the previous snapshot and matching verified District records.

The location registry is generated with `npm run locations:import -- --input-dir <GeoNames directory>` from GeoNames `IN.txt`, `admin1CodesASCII.txt`, and `admin2Codes.txt` files. The checked-in registry covers GeoNames Kerala administrative and populated-place entries under CC BY 4.0; OSM Nominatim supplements places missing from that dataset. Search autocomplete requests the local registry after a short debounce; external geocoding runs only after an explicit search action and is cached/rate-limited. Set `LOCATION_SEARCH_RADII_KM` to tune automatic nearby-theatre expansion (default `5,15,30,50` km). Only coordinates carrying a valid verified source and timestamp are used for distance-based theatre results; unverified imported coordinates remain excluded.
