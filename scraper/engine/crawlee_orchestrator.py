"""Crawlee-based crawl queue orchestrator configured for local disk storage (no Redis)."""

from __future__ import annotations

from datetime import timedelta
from pathlib import Path
from typing import Any, Callable, Optional

from crawlee.configuration import Configuration
from crawlee.crawlers import BeautifulSoupCrawler, BeautifulSoupCrawlingContext


async def run_crawlee_batch(
    urls: list[str],
    *,
    handler: Optional[Callable[[BeautifulSoupCrawlingContext], Any]] = None,
    storage_dir: Path = Path("output/crawlee_storage"),
    max_concurrency: int = 4,
    max_request_retries: int = 2,
    request_timeout_secs: int = 20,
) -> list[dict[str, Any]]:
    """Orchestrate a bounded Crawlee BeautifulSoup crawl with disk-backed queue storage."""
    if not urls:
        return []

    storage_dir.mkdir(parents=True, exist_ok=True)
    config = Configuration(
        storage_dir=str(storage_dir),
        purge_on_start=True,
        disable_browser_sandbox=True,
    )

    results: list[dict[str, Any]] = []
    crawler = BeautifulSoupCrawler(
        configuration=config,
        max_request_retries=max_request_retries,
        request_handler_timeout=timedelta(seconds=request_timeout_secs),
        max_crawl_depth=0,
    )
    # Keep concurrency bounded for 16GB RAM laptop
    crawler._concurrency_settings.desired_concurrency = max(1, min(max_concurrency, 6))

    @crawler.router.default_handler
    async def _default_handler(context: BeautifulSoupCrawlingContext) -> None:
        if handler is not None:
            payload = await handler(context)
            results.append({"url": context.request.url, "data": payload})
        else:
            title = context.soup.title.string.strip() if context.soup.title and context.soup.title.string else ""
            results.append({"url": context.request.url, "title": title})

    await crawler.run(urls)
    return results
