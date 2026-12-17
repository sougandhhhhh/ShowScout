# ShowScout — Kerala Cinema Showtimes Guide

A fast, dark-first cinema showtimes guide for Kerala built with **Astro 7**, **Cloudflare D1**, **Drizzle ORM**, **Tailwind CSS v4**, **Fontsource** (Space Grotesk, Manrope, Noto Sans Malayalam), **Orama** (`⌘K` / `Ctrl+K` client-side search), **Biome**, and **TypeScript (strict)**.

Local development runs against a local SQLite-backed D1 database via Wrangler. Ready to deploy to Cloudflare later.

## Routes

| Route | Description |
| --- | --- |
| `/` | Active city hero, quick city switcher, starting-soon shows, trending movies, theatres |
| `/movies` | City movie lineup with status filters (`now_showing`, `coming_soon`, `re_release`) |
| `/movies/[slug]` | Movie details and showtimes grouped by theatre with IST times & integer INR prices |
| `/theatres` | Theatre directory for the active city |
| `/theatres/[slug]` | Theatre details, formats, amenities, map link, and today's movies |
| `/city/[slug]` | City hub (saves `showscout_city` cookie and sets default town) |
| `/about`, `/privacy`, `/terms` | Static informational pages |
| `/404` | Custom not-found screen |
| `/api/search.json?city=...` | JSON feed backing the Orama `⌘K` search modal |

City resolution order: explicit route slug → `?city=` query parameter → `showscout_city` cookie → default `"kochi"`.

## Local Setup & Run Steps

1. **Install dependencies**

   ```sh
   pnpm install
   ```

2. **Generate Drizzle migrations** (already generated in `drizzle/migrations/`)

   ```sh
   pnpm db:generate
   ```

3. **Apply migrations to the local D1 database**

   ```sh
   pnpm db:migrate
   ```

4. **Seed local D1 from the bundled Kerala dataset** (`kerala_seats_2026-12-11_all (1).json`)

   ```sh
   pnpm db:seed
   ```

   `scripts/seed.ts` generates a re-runnable `drizzle/seed.sql` (clears existing rows in FK-safe order, then inserts 76 cities, 328 theatres, 51 movies, 711 screens, 2,972 shows, and 2,972 prices) and executes it against the local D1 database.

5. **Start the dev server**

   ```sh
   pnpm dev
   ```

## Scripts

- `pnpm dev` — Start Astro dev server with local Cloudflare bindings
- `pnpm build` — Build production Cloudflare bundle into `dist/`
- `pnpm preview` — Run built app locally with Wrangler
- `pnpm typecheck` — Strict TypeScript check (`tsc --noEmit`)
- `pnpm lint` — Check formatting and lint rules with Biome
- `pnpm lint:fix` — Auto-format and fix lint issues with Biome
- `pnpm db:generate` — Generate SQLite migrations via `drizzle-kit`
- `pnpm db:migrate` — Apply migrations to local D1 database
- `pnpm db:seed` — Generate `drizzle/seed.sql` and seed local D1
- `pnpm db:reset` — Run `db:migrate` followed by `db:seed`

## Database & Timezone Notes

- Schema lives in `src/db/schema.ts` with indexes on `shows(starts_at)`, `shows(movie_id)`, `theatres(city_id)`, and `show_prices(show_id)`.
- Ticket prices are stored as integer INR (`price_inr`).
- Show start times are stored as UTC ISO-8601 strings and displayed in `Asia/Kolkata` (IST).
- Typed query helpers live in `src/db/queries.ts`: `getShowsStartingSoon`, `getTrendingMovies`, `getMovieWithShows`, `getTheatreWithShows`, and `searchIndex`.

## Tickuttan chatbot

Tickuttan is the floating AI chat widget. It uses Groq (OpenAI-compatible) and Upstash Redis for rate limiting.

Environment variables (server-only, never commit real values):

- `GROQ_API_KEY`: Groq API key from console.groq.com.
- `GROQ_FAST_MODEL`: fast model ID, e.g. `qwen/qwen3.8-27b` (copy exactly from the Groq models page).
- `GROQ_REASON_MODEL`: reasoning model ID, default `openai/gpt-oss-120b`.
- `UPSTASH_REDIS_REST_URL`: Upstash Redis REST URL.
- `UPSTASH_REDIS_REST_TOKEN`: Upstash Redis REST token.

To get Groq model IDs, open console.groq.com/docs/models and copy the MODEL ID column exactly (lowercase, with vendor prefix).

To create the Upstash Redis database: go to console.upstash.com, create a Redis database, then copy the REST URL and REST TOKEN into the env vars.

Tune limits in `src/lib/limits.ts` (`LIMITS` constant): `userPerMinute`, `userPerDay`, `userReasonPerDay`, `dayBudget`, `minuteBudget`.

If the six mascot images are missing from `public/tickuttan/` (`greeting`, `thinking`, `searching`, `success`, `sad`, `sleepy` as PNG/WebP), the widget falls back to a 🛸 emoji so the build still works.

## Design & Accessibility Notes

- Dark default theme with a light/dark toggle that respects `prefers-color-scheme` on first visit and persists to `localStorage`.
- Uses `min-h-dvh` for fluid mobile/desktop layouts and `>= 44px` minimum touch targets on mobile controls.
- Show timing status badges pair icons with text labels (never color-only).
- Includes shimmer loading skeletons and an empty state (`"No shows in this town today"`).
- Design tokens (colors, radii, spacing, typography, and projector-beam hero) are imported from `stitch_showscout_kerala_cinema_guide/` into `tailwind.config.mjs` and `src/styles/global.css`.
