import fs from 'node:fs';
import path from 'node:path';
import { KERALA_DISTRICTS } from '../models/keralaDistrictMap.js';

/**
 * Publish gates + structured Section 6 run report generator for District runs.
 */

export function evaluatePublishGates({
  collectionResult,
  database,
  platformId,
  previousShowCount = null,
  dropExplanation = null,
}) {
  const gates = [];

  // 1. Every discovered hub was attempted, and every failure is listed.
  const hubResults = collectionResult?.hubResults || [];
  const discoveredHubs = collectionResult?.stats?.hubsDiscovered ?? hubResults.length;
  const failedHubs = hubResults.filter((h) => h.status === 'failed');
  const attemptedAll = hubResults.length >= discoveredHubs;
  gates.push({
    key: 'all_hubs_attempted',
    passed: attemptedAll && discoveredHubs > 0,
    detail: `discovered=${discoveredHubs}, attempted=${hubResults.length}, failedListed=${failedHubs.length}`,
  });

  // 2. Every cinema District links to is either stored or listed as a warning with its URL.
  const listedUnique = collectionResult?.stats?.cinemasListedUnique ?? 0;
  const stored = collectionResult?.stats?.cinemasStored ?? 0;
  const warned = collectionResult?.stats?.cinemasWarned ?? 0;
  const nonKeralaSkipped = (collectionResult?.structuredWarnings || []).filter(
    (w) => w.type === 'non_kerala_cinema_skipped',
  ).length;
  const accounted = stored + warned + nonKeralaSkipped;
  gates.push({
    key: 'cinemas_stored_or_warned',
    passed: accounted >= listedUnique,
    detail: `listedUnique=${listedUnique}, stored=${stored}, warned=${warned}, nonKeralaSkipped=${nonKeralaSkipped}`,
  });

  // 3. No theatre, film or show was created without a source URL (for active District records).
  const missingTheatreUrl = database
    .prepare(
      `SELECT COUNT(*) AS count FROM theatres t
       JOIN showtimes s ON s.theatre_id = t.id
       WHERE s.platform_id = ? AND s.status = 'active' AND (t.source_url IS NULL OR t.source_url = '')`,
    )
    .get(platformId).count;
  const missingBookingUrl = database
    .prepare(
      `SELECT COUNT(*) AS count FROM showtimes
       WHERE platform_id = ? AND status = 'active' AND (booking_url IS NULL OR booking_url = '')`,
    )
    .get(platformId).count;
  gates.push({
    key: 'source_urls_present',
    passed: missingTheatreUrl === 0 && missingBookingUrl === 0,
    detail: `theatresWithoutSourceUrl=${missingTheatreUrl}, activeShowsWithoutBookingUrl=${missingBookingUrl}`,
  });

  // 4. Every show has a theatre, a film, a date and a time.
  const incompleteShows = database
    .prepare(
      `SELECT COUNT(*) AS count FROM showtimes
       WHERE platform_id = ? AND (theatre_id IS NULL OR movie_id IS NULL OR show_date IS NULL OR show_date = '' OR show_time IS NULL OR show_time = '')`,
    )
    .get(platformId).count;
  gates.push({
    key: 'shows_have_required_fields',
    passed: incompleteShows === 0,
    detail: `incompleteShows=${incompleteShows}`,
  });

  // 5. No page was fetched that robots.txt blocks.
  const robotsOk = Boolean(collectionResult?.robotsPreflight?.ok);
  const robotsBlockedErrors = (collectionResult?.errors || []).filter((e) =>
    /robots\.txt disallows/i.test(e.message || ''),
  ).length;
  gates.push({
    key: 'robots_txt_respected',
    passed: robotsOk && robotsBlockedErrors === 0,
    detail: `preflightOk=${robotsOk}, robotsViolations=${robotsBlockedErrors}`,
  });

  // 6. Total number of shows is not more than 30% below the previous run unless explained.
  const activeShows = database
    .prepare(`SELECT COUNT(*) AS count FROM showtimes WHERE platform_id = ? AND status = 'active'`)
    .get(platformId).count;
  let dropOk = true;
  let dropDetail = `activeShows=${activeShows}, previousShows=${previousShowCount ?? 'none'}`;
  if (Number.isFinite(previousShowCount) && previousShowCount > 0) {
    const dropPct = (previousShowCount - activeShows) / previousShowCount;
    if (dropPct > 0.3 && !dropExplanation) {
      dropOk = false;
    }
    dropDetail += `, changePct=${(-dropPct * 100).toFixed(1)}%`;
  }
  gates.push({
    key: 'show_count_drop_guard',
    passed: dropOk,
    detail: dropDetail,
  });

  // 7. Unmapped format labels and unassigned districts are listed, not hidden.
  const unmappedListed = Array.isArray(collectionResult?.unmappedFormats);
  const unassignedListed = Array.isArray(collectionResult?.unassignedDistricts);
  gates.push({
    key: 'unmapped_and_unassigned_listed',
    passed: unmappedListed && unassignedListed,
    detail: `unmappedFormats=${collectionResult?.unmappedFormats?.length ?? 0}, unassignedDistricts=${collectionResult?.unassignedDistricts?.length ?? 0}`,
  });

  const passed = gates.every((gate) => gate.passed);
  return { passed, gates, activeShows };
}

export function buildRunReport({
  runId,
  collectionResult,
  ingestCounts,
  database,
  platformId,
  gatesResult,
}) {
  const districtRows = [];
  for (const d of KERALA_DISTRICTS) {
    const row = database
      .prepare(
        `SELECT
           (SELECT COUNT(DISTINCT t.id) FROM theatres t
            JOIN districts dist ON dist.id = t.district_id
            JOIN theatre_aliases ta ON ta.theatre_id = t.id
            WHERE dist.name = ? AND ta.platform_id = ?) AS theatres,
           COUNT(DISTINCT CASE WHEN s.status = 'active' THEN s.movie_id END) AS films,
           COUNT(CASE WHEN s.status = 'active' THEN 1 END) AS active_shows,
           COUNT(CASE WHEN s.status = 'stale' THEN 1 END) AS stale_shows
         FROM districts dist
         LEFT JOIN showtimes s ON s.district_id = dist.id AND s.platform_id = ?
         WHERE dist.name = ?`,
      )
      .get(d.name, platformId, platformId, d.name);

    districtRows.push({
      district: d.name,
      slug: d.slug,
      theatres: row?.theatres ?? 0,
      films: row?.films ?? 0,
      activeShows: row?.active_shows ?? 0,
      staleShows: row?.stale_shows ?? 0,
    });
  }

  const unassignedRow = database
    .prepare(
      `SELECT
         COUNT(DISTINCT t.id) AS theatres,
         COUNT(DISTINCT CASE WHEN s.status = 'active' THEN s.movie_id END) AS films,
         COUNT(CASE WHEN s.status = 'active' THEN 1 END) AS active_shows,
         COUNT(CASE WHEN s.status = 'stale' THEN 1 END) AS stale_shows
       FROM districts dist
       LEFT JOIN theatres t ON t.district_id = dist.id
       LEFT JOIN showtimes s ON s.theatre_id = t.id AND s.platform_id = ?
       WHERE dist.name = 'unassigned'`,
    )
    .get(platformId);

  const showTotals = database
    .prepare(
      `SELECT
         COUNT(*) AS total,
         COUNT(CASE WHEN status = 'active' THEN 1 END) AS active,
         COUNT(CASE WHEN status = 'stale' THEN 1 END) AS stale
       FROM showtimes WHERE platform_id = ?`,
    )
    .get(platformId);

  const timing = collectionResult?.timing || {};
  const hubResults = collectionResult?.hubResults || [];

  return {
    runId,
    generatedAt: new Date().toISOString(),
    source: 'District by Zomato',
    robotsPreflight: collectionResult?.robotsPreflight || null,
    hubs: {
      discovered: collectionResult?.stats?.hubsDiscovered ?? hubResults.length,
      read: hubResults.filter((h) => h.status === 'ok').length,
      failed: hubResults.filter((h) => h.status === 'failed').length,
      items: hubResults,
    },
    cinemas: {
      listedUnique: collectionResult?.stats?.cinemasListedUnique ?? 0,
      read: collectionResult?.stats?.cinemasRead ?? 0,
      stored: collectionResult?.stats?.cinemasStored ?? 0,
      warned: collectionResult?.stats?.cinemasWarned ?? 0,
      perHub: hubResults.map((h) => ({
        hub: h.slug,
        url: h.url,
        status: h.status,
        listed: h.cinemasListed,
        stored: h.cinemasStored,
        warned: h.cinemasWarned,
      })),
    },
    districts: districtRows,
    unassignedSummary: {
      theatres: unassignedRow?.theatres ?? 0,
      films: unassignedRow?.films ?? 0,
      activeShows: unassignedRow?.active_shows ?? 0,
      staleShows: unassignedRow?.stale_shows ?? 0,
      items: collectionResult?.unassignedDistricts || [],
    },
    shows: {
      totalInDb: showTotals?.total ?? 0,
      active: showTotals?.active ?? 0,
      stale: showTotals?.stale ?? 0,
      newThisRun: ingestCounts?.inserted ?? 0,
      changedThisRun: ingestCounts?.updated ?? 0,
      unchangedThisRun: ingestCounts?.skipped ?? 0,
      markedStaleThisRun: ingestCounts?.markedStale ?? 0,
    },
    problems: {
      warnings: collectionResult?.warnings || [],
      structuredWarnings: collectionResult?.structuredWarnings || [],
      errors: collectionResult?.errors || [],
      unmappedFormats: collectionResult?.unmappedFormats || [],
      unassignedDistricts: collectionResult?.unassignedDistricts || [],
      retries: timing.retries ?? 0,
      blocks: timing.blocks ?? 0,
    },
    timing: {
      start: timing.startedAt || null,
      end: timing.finishedAt || new Date().toISOString(),
      durationMs:
        timing.startedAt && timing.finishedAt
          ? Date.parse(timing.finishedAt) - Date.parse(timing.startedAt)
          : null,
      requestsMade: timing.requestsMade ?? 0,
      cacheHits: timing.cacheHits ?? 0,
      conditional304s: timing.conditional304s ?? 0,
    },
    publishGates: gatesResult,
  };
}

export function formatRunReportMarkdown(report) {
  const lines = [
    `# District Collection Run Report #${report.runId}`,
    ``,
    `- **Generated:** ${report.generatedAt}`,
    `- **Publish gates:** ${report.publishGates?.passed ? 'PASSED' : 'FAILED'}`,
    `- **Timing:** start=${report.timing.start} · end=${report.timing.end} · requests=${report.timing.requestsMade} · cacheHits=${report.timing.cacheHits} · 304s=${report.timing.conditional304s}`,
    `- **Hubs:** discovered=${report.hubs.discovered}, read=${report.hubs.read}, failed=${report.hubs.failed}`,
    `- **Cinemas:** listedUnique=${report.cinemas.listedUnique}, stored=${report.cinemas.stored}, warned=${report.cinemas.warned}`,
    `- **Shows:** total=${report.shows.totalInDb}, active=${report.shows.active}, new=${report.shows.newThisRun}, changed=${report.shows.changedThisRun}, stale=${report.shows.stale}`,
    `- **Problems:** retries=${report.problems.retries}, blocks=${report.problems.blocks}, warnings=${report.problems.warnings.length}, unmappedFormats=${report.problems.unmappedFormats.length}, unassignedDistricts=${report.problems.unassignedDistricts.length}`,
    ``,
    `## Publish Gates`,
    ``,
    `| Gate | Status | Detail |`,
    `| --- | --- | --- |`,
    ...(report.publishGates?.gates || []).map((g) => `| ${g.key} | ${g.passed ? 'PASS' : 'FAIL'} | ${g.detail} |`),
    ``,
    `## All 14 Kerala Districts`,
    ``,
    `| District | Theatres | Films | Active Shows | Stale Shows |`,
    `| --- | ---: | ---: | ---: | ---: |`,
    ...report.districts.map((d) => `| ${d.district} | ${d.theatres} | ${d.films} | ${d.activeShows} | ${d.staleShows} |`),
    `| Unassigned | ${report.unassignedSummary.theatres} | ${report.unassignedSummary.films} | ${report.unassignedSummary.activeShows} | ${report.unassignedSummary.staleShows} |`,
    ``,
    `## Hubs`,
    ``,
    `| Hub | Status | Listed | Stored | Warned | URL |`,
    `| --- | --- | ---: | ---: | ---: | --- |`,
    ...report.cinemas.perHub.map((h) => `| ${h.hub} | ${h.status} | ${h.listed} | ${h.stored} | ${h.warned} | ${h.url} |`),
  ];

  if (report.problems.unmappedFormats.length) {
    lines.push('', '## Unmapped Formats', '', ...report.problems.unmappedFormats.map((f) => `- \`${f}\``));
  }
  if (report.problems.unassignedDistricts.length) {
    lines.push(
      '',
      '## Unassigned Districts',
      '',
      ...report.problems.unassignedDistricts.map((u) => `- ${u.name} (${u.address || 'no address'}) — ${u.sourceUrl}`),
    );
  }
  if (report.problems.warnings.length) {
    lines.push('', '## Warnings', '', ...report.problems.warnings.map((w) => `- ${w}`));
  }

  return `${lines.join('\n')}\n`;
}

export function writeRunReportFiles({ report, reportsDir }) {
  fs.mkdirSync(reportsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const jsonFile = path.join(reportsDir, `district-run-${stamp}.json`);
  const mdFile = path.join(reportsDir, `district-run-${stamp}.md`);
  const latestJson = path.join(reportsDir, 'latest-district-run.json');
  const latestMd = path.join(reportsDir, 'latest-district-run.md');
  const md = formatRunReportMarkdown(report);
  const jsonText = `${JSON.stringify(report, null, 2)}\n`;

  fs.writeFileSync(jsonFile, jsonText, 'utf8');
  fs.writeFileSync(mdFile, md, 'utf8');
  fs.writeFileSync(latestJson, jsonText, 'utf8');
  fs.writeFileSync(latestMd, md, 'utf8');

  return { jsonFile, mdFile, latestJson, latestMd };
}
