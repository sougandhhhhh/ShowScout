# API reference

The local API runs at `http://localhost:8787/api/v1`.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/health` | Health and service timestamp |
| GET | `/regions` | Active rollout regions |
| GET | `/movies` | Movie metadata list |
| GET | `/movies/:slug` | Movie detail |
| GET | `/theatres` | Theatre directory |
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

Run `npm run locations:audit` to compare the checked-in theatre snapshot with OpenStreetMap Nominatim. The read-only audit caches responses under `.cache/`, waits at least 1.1 seconds between requests, and reports missing, duplicate, road-level, distant, ambiguous, and similarly named results. Use `-- --districts kozhikode,thrissur` or `--theatre-id dist-thr-1054725` to narrow the scope, or `--offline` to use cached results only. Add `--apply` only when reviewed results should be persisted: it applies a unique, same-district OSM cinema match, preserves already verified coordinates, and leaves uncertain records flagged for review. The current snapshot's 64 theatres across 8 represented districts were also cross-checked against matching Google Maps place listings. OSM features remain the coordinate source where a matching cinema, theatre, or mall feature is available; each record identifies Google Maps as the source where it supplied the verified place point. Location-source attribution is recorded per theatre.
