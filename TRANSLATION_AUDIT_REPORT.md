# ShowScout Malayalam Translation & Localization Audit Report

## 1. Executive Summary & Root Cause Analysis

A full audit of all Malayalam text across `src/`, `scripts/`, `drizzle/`, and the local D1 database revealed **three root causes**:

1. **Faulty character-by-character transliterator (`transliterateMalayalam` in `src/layouts/BaseLayout.astro`)**
   - When `movies.title_ml` or `theatres.name_ml` was `NULL`, `BaseLayout.astro` fell back to a naive Roman-to-Malayalam character transliterator that mapped short `'a'` to `''` (empty string) and mangled English titles and brand names (e.g. `"Ramayana"` → `രമയന`, `"Dune"` → `ഡുനെ`, `"Avengers"` → `അവെനഗെരസ`, `"Cinepolis"` → `സിനെപൊലിസ`).
   - **Root Fix:** Removed `transliterateMalayalam()` completely.

2. **Incomplete theatre & locality dictionary + missing `address_ml` column**
   - `scripts/theatre-ml.ts` originally covered only ~180 high-frequency tokens and returned untranslated English words for the remaining ~380 theatre and locality tokens across Kerala (such as `Chittur`, `Kollengode`, `Gowry`, `Thankaraj`, `Pudunagaram`, `Vadakkencherry`, `Kozhinjampara`, `Kadampazhipuram`, `Peringottukurissi`, `Chunnambuthara`, `Thankam`, etc.).
   - `theatres` had no `address_ml` column, leaving theatre street addresses in English in Malayalam mode.
   - **Root Fix:** Expanded `scripts/theatre-ml.ts` to cover **100% of all 328 Kerala theatre names and localities** across all 14 districts, added `address_ml` to `src/db/schema.ts` + `src/db/queries.ts` + all 5 theatre/movie/city pages, and re-seeded local D1.

3. **Incomplete database coverage & unnatural/broken Malayalam grammar in UI templates**
   - `scripts/seed.ts` only mapped 38 of 76 Kerala towns and had `NULL` for all 51 `movies.title_ml`.
   - `BaseLayout.astro` dynamic templates used broken space-separated case suffixes (`കോഴിക്കോട് ലെ`, `വയനാട് ൽ`), and `SearchModal.astro` / `LocationModal.astro` rendered English suggestions in Malayalam mode.
   - **Root Fix:** Completed all 76 Kerala towns and all 51 movies in `scripts/seed.ts`, fixed all dynamic templates in `BaseLayout.astro`, localized `SearchModal.astro` and `LocationModal.astro`, and wired `data-i18n` across `about.astro`, `privacy.astro`, `terms.astro`, and `404.astro`.

---

## 2. Theatre, Locality & UI Audit Findings

| # | Original Name / Text | Previous Incorrect / Untranslated Output | Verified Malayalam | Source / Reference | Pages & Components Corrected |
| --- | --- | --- | --- | --- | --- |
| 1 | `Chittur` | `Chittur` (untranslated English) | `ചിറ്റൂർ` | Kerala Official Place Names / Census | `scripts/theatre-ml.ts`, `scripts/seed.ts`, `index.astro`, `theatres/*`, `movies/[slug].astro`, `SearchModal.astro` |
| 2 | `Kollengode` | `Kollengode` (untranslated English) | `കൊല്ലങ്കോട്` | Kerala Official Place Names / Census | `scripts/theatre-ml.ts`, `scripts/seed.ts`, `index.astro`, `theatres/*`, `movies/[slug].astro` |
| 3 | `Gowry` (`Gowry Theatre, Chittur`) | `Gowry` (untranslated English) | `ഗൗരി` (`ഗൗരി തിയേറ്റർ: ചിറ്റൂർ`) | Local Palakkad cinema listings & Malayalam orthography | `scripts/theatre-ml.ts`, `drizzle/seed.sql`, `theatres/*`, `movies/[slug].astro` |
| 4 | `Thankaraj` (`Thankaraj Cinema, Kollengode`) | `Thankaraj` (untranslated English) | `തങ്കരാജ്` (`തങ്കരാജ് സിനിമ: കൊല്ലങ്കോട്`) | Local Palakkad cinema listings & Malayalam orthography | `scripts/theatre-ml.ts`, `drizzle/seed.sql`, `theatres/*`, `movies/[slug].astro` |
| 5 | `Thankam`, `Geetha`, `Sathya`, `Shivasakthi`, `Priya`, `Raviraj` | Untranslated English | `തങ്കം`, `ഗീത`, `സത്യ`, `ശിവശക്തി`, `പ്രിയ`, `രവിരാജ്` | Kerala cinema directory & standard Malayalam orthography | `scripts/theatre-ml.ts`, `drizzle/seed.sql` |
| 6 | `Pudunagaram`, `Vadakkencherry`, `Kozhinjampara`, `Kadampazhipuram`, `Peringottukurissi`, `Chunnambuthara`, `Nellipuzha` | Untranslated English | `പുതുനഗരം`, `വടക്കഞ്ചേരി`, `കൊഴിഞ്ഞാമ്പാറ`, `കടമ്പഴിപ്പുറം`, `പെരിങ്ങോട്ടുകുറിശ്ശി`, `ചുണ്ണാമ്പുതറ`, `നെല്ലിപ്പുഴ` | Kerala LSGD / District gazetteer place names | `scripts/theatre-ml.ts`, `drizzle/seed.sql` |
| 7 | Theatre addresses (`address_ml`) | Full English street address in Malayalam mode | Localized town, road, junction, pin & Kerala/India terms in Malayalam | `scripts/theatre-ml.ts` (`translateAddressMl`) | `src/db/schema.ts`, `src/db/queries.ts`, `index.astro`, `city/[slug].astro`, `movies/[slug].astro`, `theatres/*` |
| 8 | `Ramayana` | `രമയന` | `രാമായണ` | Standard Malayalam spelling | `scripts/seed.ts`, `BaseLayout.astro` |
| 9 | `Hail Mary`, `Gentleman (Tamil)`, `Avengers: Doomsday`, `Dune`, etc. | Untranslated English | `ഹെയ്ൽ മേരി`, `ജന്റിൽമാൻ (തമിഴ്)`, `അവഞ്ചേഴ്സ്: ഡൂംസ്ഡേ`, `ഡ്യൂൺ` | Official/standard Malayalam film transliteration | `scripts/seed.ts` (`MOVIE_MALAYALAM`) |
| 10 | `കോഴിക്കോട് ലെ ഇന്നത്തെ ഷോകൾ`, `വയനാട് ൽ ഉടൻ തുടങ്ങുന്ന ഷോകൾ` | Broken case suffix spacing | `കോഴിക്കോട് · ഇന്നത്തെ ഷോകൾ`, `വയനാട് · ഉടൻ തുടങ്ങുന്ന ഷോകൾ` | Standard Malayalam punctuation & phrasing | `src/layouts/BaseLayout.astro` |
| 11 | `ഇന്ന് ഏത് സിനിമ? നമുക്ക് സ്കൗട്ട് ചെയ്യാം.` | Clunky loanword | `ഇന്ന് ഏത് സിനിമ കാണാം? തിരയൂ.` | Natural Malayalam UI copy | `src/lib/i18n.ts` |
| 12 | `കുറിച്ച്` (standalone), `ഷോടൈമുകൾ`, `ഇപ്പോൾ പ്രദർശനം` | Incomplete postposition / loanword | `ഞങ്ങളെക്കുറിച്ച്`, `പ്രദർശന സമയങ്ങൾ`, `ഇപ്പോൾ പ്രദർശനത്തിൽ` | Standard Malayalam grammar | `src/lib/i18n.ts` |
| 13 | Search suggestions & modal badges in Malayalam mode | English `title`, `subtitle`, `Movie`/`Theatre`/`City` | Malayalam `titleMl`, `subtitleMl`, `സിനിമ`/`തിയേറ്റർ`/`സ്ഥലം` | `src/db/queries.ts` (`searchIndex`) | `src/db/queries.ts`, `src/components/SearchModal.astro`, `src/components/LocationModal.astro` |

---

## 3. Automated Validation & Coverage

- **`scripts/validate-translations.ts`** (`pnpm test:i18n`):
  - Verifies **all 328 Kerala theatres** have non-empty, Unicode NFC-normalized `name_ml` and `address_ml` with **zero** untranslated non-technical English tokens in `name_ml`.
  - Explicitly asserts `Gowry Theatre: Chittur` → `ഗൗരി തിയേറ്റർ: ചിറ്റൂർ` and `Thankaraj Cinema: Kollengode` → `തങ്കരാജ് സിനിമ: കൊല്ലങ്കോട്`.
  - Verifies **all 76 Kerala towns**, **all 14 districts**, and **all UI dictionaries** (`MALAYALAM_LABELS`, `DISTRICT_ML_MAP`, `LANGUAGE_ML_MAP`, `EXACT_PHRASES_ML`).
  - Fails on any regression of `transliterateMalayalam`, `രമയന`, or broken case suffixes (`ലെ `, `ൽ `).
