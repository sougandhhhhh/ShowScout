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

Tickuttan is the floating AI chat widget. It uses Groq (OpenAI-compatible) with in-memory rate limiting.

Environment variables (server-only, never commit real values):

- `GROQ_API_KEY`: Groq API key from console.groq.com.
- `GROQ_FAST_MODEL`: fast model ID, e.g. `qwen/qwen3.8-27b` (copy exactly from the Groq models page).
- `GROQ_REASON_MODEL`: reasoning model ID, default `openai/gpt-oss-120b`.

To get Groq model IDs, open console.groq.com/docs/models and copy the MODEL ID column exactly (lowercase, with vendor prefix).

Tune limits in `src/lib/limits.ts` (`LIMITS` constant): `userPerMinute`, `userPerDay`, `userReasonPerDay`, `dayBudget`, `minuteBudget`.

Rate limits are in-memory per server instance (soft limits on serverless); the global token budget and Groq's own 429s are the real protection.

If the six mascot images are missing from `public/tickuttan/` (`greeting`, `thinking`, `searching`, `success`, `sad`, `sleepy` as PNG/WebP), the widget falls back to a 🛸 emoji so the build still works.

## Design & Accessibility Notes

- Dark default theme with a light/dark toggle that respects `prefers-color-scheme` on first visit and persists to `localStorage`.
- Uses `min-h-dvh` for fluid mobile/desktop layouts and `>= 44px` minimum touch targets on mobile controls.
- Show timing status badges pair icons with text labels (never color-only).
- Includes shimmer loading skeletons and an empty state (`"No shows in this town today"`).
- Design tokens (colors, radii, spacing, typography, and projector-beam hero) are imported from `stitch_showscout_kerala_cinema_guide/` into `tailwind.config.mjs` and `src/styles/global.css`.

## UI Tooling

Professional frontend UI workflow added on the `ui-tooling-setup` branch.

| Tool | Status | npm script | How to run |
| --- | --- | --- | --- |
| Tailwind CSS | Installed (v4) | (build uses it) | `pnpm dev` / `pnpm build` |
| shadcn/ui | Skipped (React/Next only; this project is Astro) | - | - |
| Lucide icons | Installed (`lucide`) | - | Import from `lucide` in client scripts |
| Fontsource (Inter) | Installed | - | Imported in `src/styles/global.css`; default sans in Tailwind |
| Prettier + Tailwind sort | Installed | `format`, `format:check` | `pnpm format` / `pnpm format:check` |
| ESLint + jsx-a11y | Installed | `lint:eslint` | `pnpm lint:eslint` |
| VS Code workspace | Configured | - | Open folder; install recommended extensions |
| Storybook | Initialized | `storybook`, `build-storybook` | `pnpm storybook` (port 6006) |
| Lighthouse CI | Installed | `lighthouse` | `pnpm lighthouse` |
| Motion (framer-motion successor) | Installed (`motion`) | - | Use `src/components/FadeIn.astro` |

Notes:
- `pnpm lint` still runs Biome; `pnpm lint:eslint` runs ESLint with accessibility rules.
- Storybook includes `@storybook/addon-a11y`.
- `framer-motion` itself is React-only; `motion` (vanilla API) is used for Astro instead.


## Responsive & QA Guide

### Design Tokens (`src/styles/global.css`)
- **Fluid type scale:** `--step-0` (`clamp(0.9375rem, ..., 1rem)`) through `--step-5` (`clamp(2.25rem, ..., 3.5rem)`).
- **Spacing scale:** `--space-1` (`0.25rem`) through `--space-8` (`4rem`).
- **Fluid side gutter:** `--page-gutter: clamp(1rem, 4vw, 3rem)`.
- **Z-index scale:** `--z-bg: 0`, `--z-base: 1`, `--z-nav: 50`, `--z-mascot: 60`, `--z-modal: 70`, `--z-toast: 80`.
- **Fonts:** `Space Grotesk` / `Manrope` / `Inter` + `Noto Sans Malayalam` + `Noto Sans Tamil`.
- **Safari/iOS & overflow guards:** `viewport-fit=cover`, `overflow-x: clip`, `min-height: 100dvh` flex-column body, `16px` form inputs under `640px`, `-webkit-tap-highlight-color: transparent`, `textarea:focus-visible`, and `visualViewport` keyboard offset handling in `TickuttanChat.astro`.
- **Background performance:** `NoiseBackground.astro` caps DPR at `2`, respects `prefers-reduced-motion`, and pauses `requestAnimationFrame` when the tab is hidden.

### Automated Verification
- TypeScript check: `pnpm typecheck`
- Astro check: `pnpm check`
- Lint & format: `pnpm lint` / `pnpm format:check`
- Responsive overflow matrix (`320px`–`3840px`, dark + light): `pnpm test:ui` (requires `playwright`: `pnpm add -D playwright && npx playwright install chromium`)
- Lighthouse CI: `pnpm lighthouse`
