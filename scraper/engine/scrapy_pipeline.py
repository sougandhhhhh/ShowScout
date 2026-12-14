"""Scrapy item pipeline & structured spider for ShowScout HTML/JSON extraction."""

from __future__ import annotations

from typing import Any, Iterable

import scrapy
from bs4 import BeautifulSoup
from scrapy.exceptions import DropItem


class ShowScoutValidationPipeline:
    """Scrapy item pipeline enforcing required fields and duplicate-key filtering."""

    def open_spider(self, spider: scrapy.Spider) -> None:
        self.seen_keys: set[str] = set()

    def process_item(self, item: dict[str, Any], spider: scrapy.Spider) -> dict[str, Any]:
        kind = item.get("kind")
        key = item.get("dedup_key")
        if not kind or not key:
            raise DropItem(f"Missing kind or dedup_key: {item!r}")
        composite = f"{kind}:{key}"
        if composite in self.seen_keys:
            raise DropItem(f"Duplicate item dropped: {composite}")
        self.seen_keys.add(composite)
        return item


class ShowScoutFixtureSpider(scrapy.Spider):
    """Reusable Scrapy spider for parsing local HTML/JSON fixtures or static pages."""

    name = "showscout_fixture"
    custom_settings = {
        "LOG_ENABLED": False,
        "ROBOTSTXT_OBEY": True,
        "CONCURRENT_REQUESTS": 4,
        "ITEM_PIPELINES": {
            "engine.scrapy_pipeline.ShowScoutValidationPipeline": 300,
        },
    }

    def __init__(self, urls: Iterable[str] | None = None, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.start_urls = list(urls or [])

    def parse(self, response: scrapy.http.Response, **kwargs: Any) -> Iterable[dict[str, Any]]:
        soup = BeautifulSoup(response.text, "lxml")
        title = soup.title.string.strip() if soup.title and soup.title.string else ""
        yield {
            "kind": "page",
            "dedup_key": response.url,
            "url": response.url,
            "title": title,
        }
