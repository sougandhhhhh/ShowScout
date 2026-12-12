"""Discovery helpers with MemoryAdaptiveDispatcher, soft-block backoff, and request auditing."""

from __future__ import annotations

import asyncio
import random
import re
from dataclasses import dataclass, field
from typing import Any, Optional
from urllib.parse import urlparse

import httpx
from crawl4ai import AsyncWebCrawler, CrawlerRunConfig, MemoryAdaptiveDispatcher

from crawler_config import build_dispatcher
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


async def crawl_with_dispatcher(
    crawler: AsyncWebCrawler,
    urls: list[str],
    run_config: CrawlerRunConfig,
    audit: RequestAudit,
    *,
    dispatcher: Optional[MemoryAdaptiveDispatcher] = None,
    concurrency: int = 3,
    max_retries: int = 2,
) -> dict[str, Any]:
    """Crawl URLs in polite rate-limited batches with soft-block detection & retry."""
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
    crawler: AsyncWebCrawler,
    run_config: CrawlerRunConfig,
    audit: RequestAudit,
    *,
    only_cities: Optional[list[str]] = None,
    dispatcher: Optional[MemoryAdaptiveDispatcher] = None,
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
    crawled = await crawl_with_dispatcher(crawler, urls, run_config, audit, dispatcher=dispatcher)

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
    crawler: AsyncWebCrawler,
    run_config: CrawlerRunConfig,
    cities: list[DiscoveredCity],
    audit: RequestAudit,
    *,
    dispatcher: Optional[MemoryAdaptiveDispatcher] = None,
) -> dict[str, tuple[list[dict[str, Any]], dict[str, str]]]:
    """Crawl /<city>/cinemas for Kerala cities with active movies."""
    active_cities = [c for c in cities if c.movie_count > 0]
    skipped = len(cities) - len(active_cities)
    audit.pages_skipped_dedup += skipped

    urls = [f"{BASE_URL}/{c.city_slug}/cinemas" for c in active_cities]
    crawled = await crawl_with_dispatcher(crawler, urls, run_config, audit, dispatcher=dispatcher)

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
