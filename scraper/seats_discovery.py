"""Discovery helpers with MemoryAdaptiveDispatcher, soft-block backoff, and request auditing."""

from __future__ import annotations

import asyncio
import random
import re
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any, Optional
from urllib.parse import urlparse

import httpx

if TYPE_CHECKING:
    from crawl4ai import AsyncWebCrawler, CrawlerRunConfig, MemoryAdaptiveDispatcher

from seats_parsers import (
    BASE_URL,
    KERALA_CITY_TO_DISTRICT,
    extract_city_payload,
    extract_venues_payload,
    infer_district,
)


@dataclass
class DiscoveredCity:
    city_slug: str
    city_name: str
    district: str
    movie_count: int = 0

SITEMAP_MAIN_URL = f"{BASE_URL}/sitemaps/main.xml"

NON_CITY_SLUGS = {
    "",
    "seats.movie",
    "how-it-works",
    "about",
    "extension",
    "support",
    "promote",
    "guides",
    "blog",
    "privacy",
    "terms",
    "infinity-vision",
}

KERALA_CITY_CANDIDATES: list[str] = list(KERALA_CITY_TO_DISTRICT.keys())


@dataclass
class HttpxCrawlResult:
    """Lightweight CrawlResult-compatible container returned by crawl_with_httpx."""

    url: str
    status_code: int
    html: str
    success: bool
    network_requests: list[dict[str, Any]] = field(default_factory=list)


@dataclass
class RequestAudit:
    """Tracks page and network request footprint across the pipeline."""

    pages_requested: int = 0
    pages_succeeded: int = 0
    pages_skipped_dedup: int = 0
    pages_skipped_checkpoint: int = 0
    total_http_requests: int = 0
    seats_movie_hits: int = 0
    blocked_403_429: int = 0
    failed_urls: list[str] = field(default_factory=list)

    def record_result(self, res: Any) -> bool:
        """Record network stats from a CrawlResult. Returns True if soft-blocked."""
        status = getattr(res, "status_code", None)
        reqs = getattr(res, "network_requests", None) or []
        self.total_http_requests += len(reqs)
        for r in reqs:
            u = r.get("url") or ""
            if "seats.movie" in urlparse(u).netloc.lower():
                self.seats_movie_hits += 1
            r_status = r.get("status") or r.get("status_code")
            if r_status in (403, 429):
                self.blocked_403_429 += 1

        if status in (403, 429):
            self.blocked_403_429 += 1
            return True

        html_low = (getattr(res, "html", "") or "")[:2000].lower()
        if any(sig in html_low for sig in ("access denied", "too many requests", "rate limit exceeded", "cf-chl-bypass")):
            self.blocked_403_429 += 1
            return True

        return False


def fetch_sitemap_city_slugs(timeout: float = 15.0) -> list[str]:
    """Fetch city candidate slugs from seats.movie/sitemaps/main.xml."""
    try:
        resp = httpx.get(SITEMAP_MAIN_URL, timeout=timeout, follow_redirects=True)
        resp.raise_for_status()
    except Exception:
        return []

    locs = re.findall(r"<loc>(.*?)</loc>", resp.text)
    slugs: list[str] = []
    for url in locs:
        if url.count("/") == 3:
            slug = url.rstrip("/").split("/")[-1].strip().lower()
            if slug and slug not in NON_CITY_SLUGS:
                slugs.append(slug)
    return slugs


async def crawl_with_httpx(
    urls: list[str],
    audit: RequestAudit,
    *,
    concurrency: int = 6,
    max_retries: int = 3,
    timeout_s: float = 20.0,
) -> dict[str, HttpxCrawlResult]:
    """Fetch seats.movie SSR HTML pages directly via pooled async httpx with polite pacing & retry."""
    if not urls:
        return {}

    results_map: dict[str, HttpxCrawlResult] = {}
    pending = list(dict.fromkeys(urls))
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        ),
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
    }

    for attempt in range(max_retries + 1):
        if not pending:
            break

        next_pending: list[str] = []
        saw_block = False
        cur_concurrency = max(1, concurrency if attempt == 0 else max(2, concurrency // 2))
        sem = asyncio.Semaphore(cur_concurrency)
        completed = 0
        total = len(pending)

        limits = httpx.Limits(
            max_connections=max(4, cur_concurrency * 2),
            max_keepalive_connections=max(2, cur_concurrency),
        )
        async with httpx.AsyncClient(
            follow_redirects=True,
            timeout=httpx.Timeout(timeout_s, connect=10.0),
            headers=headers,
            limits=limits,
        ) as client:

            async def _fetch_one(target_url: str) -> tuple[str, HttpxCrawlResult | None]:
                async with sem:
                    await asyncio.sleep(random.uniform(0.06, 0.18))
                    audit.pages_requested += 1
                    try:
                        resp = await client.get(target_url)
                        net_reqs = [{"url": str(resp.url), "status": resp.status_code}]
                        res = HttpxCrawlResult(
                            url=target_url,
                            status_code=resp.status_code,
                            html=resp.text if resp.status_code == 200 else "",
                            success=(resp.status_code == 200 and bool(resp.text)),
                            network_requests=net_reqs,
                        )
                        return target_url, res
                    except Exception:
                        return target_url, None

            chunk_size = max(cur_concurrency * 4, 20)
            for i in range(0, total, chunk_size):
                chunk = pending[i : i + chunk_size]
                batch_outcomes = await asyncio.gather(*(_fetch_one(u) for u in chunk))
                for target_url, res in batch_outcomes:
                    completed += 1
                    if res is None:
                        next_pending.append(target_url)
                        continue
                    is_blocked = audit.record_result(res)
                    if is_blocked:
                        saw_block = True
                        next_pending.append(target_url)
                    elif res.success:
                        results_map[target_url] = res
                        audit.pages_succeeded += 1
                    elif res.status_code == 404 and attempt >= 1:
                        # Confirmed 404 after one retry; do not loop indefinitely
                        results_map[target_url] = res
                    else:
                        next_pending.append(target_url)

                if completed % 40 < chunk_size or completed == total:
                    print(
                        f"  [httpx] attempt {attempt + 1}: {completed}/{total} URLs processed (ok={len(results_map)})",
                        flush=True,
                    )

        pending = next_pending
        if pending and attempt < max_retries:
            backoff = (4.0 * (2 ** attempt)) if saw_block else (1.5 * (attempt + 1))
            print(f"  [httpx] retrying {len(pending)} URLs after {backoff:.1f}s backoff...", flush=True)
            await asyncio.sleep(backoff)

    for url in pending:
        if url not in results_map and url not in audit.failed_urls:
            audit.failed_urls.append(url)

    return results_map


async def crawl_with_dispatcher(
    crawler: Optional[Any],
    urls: list[str],
    run_config: Any,
    audit: RequestAudit,
    *,
    dispatcher: Optional[Any] = None,
    concurrency: int = 3,
    max_retries: int = 2,
) -> dict[str, Any]:
    """Crawl URLs via direct httpx (when crawler is None) or Crawl4AI browser batches."""
    if crawler is None:
        return await crawl_with_httpx(
            urls,
            audit,
            concurrency=concurrency,
            max_retries=max(max_retries, 3),
        )
    if not urls:
        return {}

    results_map: dict[str, Any] = {}
    pending = list(urls)
    batch_size = max(1, concurrency)

    for attempt in range(max_retries + 1):
        if not pending:
            break
        next_pending: list[str] = []
        saw_block = False

        for i in range(0, len(pending), batch_size):
            batch = pending[i : i + batch_size]
            audit.pages_requested += len(batch)
            batch_cfg = run_config.clone(semaphore_count=batch_size, page_timeout=30000)
            try:
                batch_results = await asyncio.wait_for(
                    crawler.arun_many(batch, config=batch_cfg),
                    timeout=55.0,
                )
            except asyncio.TimeoutError:
                print(f"  [crawl] batch timeout at {i}/{len(pending)}, retrying individually...", flush=True)
                batch_results = []
                for single_url in batch:
                    try:
                        s_res = await asyncio.wait_for(
                            crawler.arun(single_url, config=batch_cfg),
                            timeout=25.0,
                        )
                        batch_results.append(s_res)
                    except Exception:
                        next_pending.append(single_url)

            live_fetched = False
            for res in batch_results:
                if getattr(res, "network_requests", None):
                    live_fetched = True
                is_blocked = audit.record_result(res)
                if is_blocked:
                    saw_block = True
                    next_pending.append(res.url)
                elif res.success and res.html:
                    results_map[res.url] = res
                    audit.pages_succeeded += 1
                else:
                    next_pending.append(res.url)

            done_cnt = min(i + batch_size, len(pending))
            if done_cnt % 20 < batch_size or done_cnt == len(pending):
                print(f"  [crawl] attempt {attempt + 1}: {done_cnt}/{len(pending)} URLs processed", flush=True)

            if live_fetched and i + batch_size < len(pending):
                await asyncio.sleep(random.uniform(1.0, 2.5))

        pending = next_pending
        if pending and attempt < max_retries:
            backoff = (4.0 * (2 ** attempt)) if saw_block else (2.0 * (attempt + 1))
            await asyncio.sleep(backoff)

    for url in pending:
        if url not in results_map and url not in audit.failed_urls:
            audit.failed_urls.append(url)

    return results_map


async def discover_kerala_cities(
    crawler: Optional[Any],
    run_config: Any,
    audit: RequestAudit,
    *,
    only_cities: Optional[list[str]] = None,
    dispatcher: Optional[Any] = None,
    concurrency: int = 6,
) -> tuple[list[DiscoveredCity], dict[str, list[dict[str, Any]]]]:
    """Discover all Kerala cities/towns on seats.movie and their movie listings."""
    if only_cities:
        candidate_slugs = [c.strip().lower() for c in only_cities if c.strip()]
    else:
        sitemap_slugs = fetch_sitemap_city_slugs()
        known_other_states = {
            "national-capital-region-ncr", "mumbai", "bengaluru", "hyderabad", "chennai",
            "kolkata", "pune", "ahmedabad", "chandigarh", "coimbatore", "madurai",
            "jaipur", "lucknow", "indore", "nagpur", "mangaluru-mangalore", "mysuru-mysore",
            "hubballi-hubli", "vizag-visakhapatnam", "vijayawada", "guntur", "warangal",
            "tirupati", "salem", "tirunelveli", "vellore", "erode", "pondicherry",
            "bhubaneswar", "surat", "vadodara", "rajkot", "nashik",
            "chhatrapati-sambhajinagar-aurangabad", "kolhapur", "bhopal", "raipur",
            "patna", "ranchi", "guwahati", "dehradun", "kanpur", "varanasi", "agra",
            "ludhiana", "amritsar", "jalandhar", "goa", "jammu", "siliguri", "jamshedpur",
            "udaipur", "belagavi-belgaum",
        }
        extra_sitemap = [s for s in sitemap_slugs if s not in known_other_states]
        candidate_slugs = list(dict.fromkeys([*KERALA_CITY_CANDIDATES, *extra_sitemap]))

    # Skip "trivandrum" if "thiruvananthapuram-trivandrum" is already in candidate_slugs
    if "thiruvananthapuram-trivandrum" in candidate_slugs and "trivandrum" in candidate_slugs:
        candidate_slugs.remove("trivandrum")

    urls = [f"{BASE_URL}/{slug}" for slug in candidate_slugs]
    crawled = await crawl_with_dispatcher(
        crawler,
        urls,
        run_config,
        audit,
        dispatcher=dispatcher,
        concurrency=concurrency,
    )

    cities: list[DiscoveredCity] = []
    movies_by_city: dict[str, list[dict[str, Any]]] = {}

    for slug in candidate_slugs:
        url = f"{BASE_URL}/{slug}"
        res = crawled.get(url)
        if not res:
            continue
        city_info, movies_raw = extract_city_payload(res.html, slug)
        if not city_info.get("known"):
            continue
        if (city_info.get("state") or "").strip().lower() != "kerala":
            continue

        city_name = str(city_info.get("name") or slug).strip()
        cities.append(
            DiscoveredCity(
                city_slug=slug,
                city_name=city_name,
                district=infer_district(slug, city_name),
                movie_count=len(movies_raw),
            )
        )
        movies_by_city[slug] = movies_raw

    return cities, movies_by_city


async def discover_city_theatres(
    crawler: Optional[Any],
    run_config: Any,
    cities: list[DiscoveredCity],
    audit: RequestAudit,
    *,
    dispatcher: Optional[Any] = None,
    concurrency: int = 6,
) -> dict[str, tuple[list[dict[str, Any]], dict[str, str]]]:
    """Crawl /<city>/cinemas for Kerala cities with active movies."""
    active_cities = [c for c in cities if c.movie_count > 0]
    skipped = len(cities) - len(active_cities)
    audit.pages_skipped_dedup += skipped

    urls = [f"{BASE_URL}/{c.city_slug}/cinemas" for c in active_cities]
    crawled = await crawl_with_dispatcher(
        crawler,
        urls,
        run_config,
        audit,
        dispatcher=dispatcher,
        concurrency=concurrency,
    )

    venues_by_city: dict[str, tuple[list[dict[str, Any]], dict[str, str]]] = {}
    for city in cities:
        url = f"{BASE_URL}/{city.city_slug}/cinemas"
        res = crawled.get(url)
        if not res:
            venues_by_city[city.city_slug] = ([], {})
            continue
        venues_raw, code_to_url = extract_venues_payload(res.html, city.city_slug)
        venues_by_city[city.city_slug] = (venues_raw, code_to_url)

    return venues_by_city
