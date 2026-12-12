"""Modular configuration builders for Crawl4AI pipelines.

Keeps browser, markdown, proxy, rate-limiting, and extraction settings
decoupled from the runner so strategies can be swapped without modifying
the core crawler loop.
"""

from __future__ import annotations

from typing import Optional, Union

from crawl4ai import (
    BrowserConfig,
    CacheMode,
    CrawlerRunConfig,
    MemoryAdaptiveDispatcher,
    ProxyConfig,
    RateLimiter,
)
from crawl4ai.content_filter_strategy import PruningContentFilter
from crawl4ai.extraction_strategy import ExtractionStrategy
from crawl4ai.markdown_generation_strategy import (
    DefaultMarkdownGenerator,
    MarkdownGenerationStrategy,
)
from crawl4ai.proxy_strategy import ProxyRotationStrategy


def build_browser_config(
    *,
    headless: bool = True,
    verbose: bool = False,
    enable_stealth: bool = True,
    light_mode: bool = True,
    text_mode: bool = True,
    avoid_ads: bool = True,
    proxy_config: Optional[Union[ProxyConfig, dict, str]] = None,
) -> BrowserConfig:
    """Create a reusable BrowserConfig tuned for minimal request footprint."""
    return BrowserConfig(
        browser_type="chromium",
        headless=headless,
        verbose=verbose,
        enable_stealth=enable_stealth,
        light_mode=light_mode,
        text_mode=text_mode,
        avoid_ads=avoid_ads,
        proxy_config=proxy_config,
    )


def build_markdown_generator(
    *,
    prune: bool = True,
    threshold: float = 0.48,
    min_word_threshold: int = 0,
) -> DefaultMarkdownGenerator:
    """Create a Markdown generator tuned for clean LLM/RAG ingestion."""
    content_filter = (
        PruningContentFilter(
            threshold=threshold,
            threshold_type="fixed",
            min_word_threshold=min_word_threshold,
        )
        if prune
        else None
    )
    return DefaultMarkdownGenerator(content_filter=content_filter)


def build_run_config(
    *,
    extraction_strategy: Optional[ExtractionStrategy] = None,
    markdown_generator: Optional[MarkdownGenerationStrategy] = None,
    proxy_config: Optional[Union[ProxyConfig, list[ProxyConfig], dict, str]] = None,
    proxy_rotation_strategy: Optional[ProxyRotationStrategy] = None,
    cache_mode: CacheMode = CacheMode.ENABLED,
    check_robots_txt: bool = True,
    capture_network_requests: bool = True,
    word_count_threshold: int = 10,
    excluded_tags: Optional[list[str]] = None,
    remove_overlay_elements: bool = True,
    verbose: bool = False,
) -> CrawlerRunConfig:
    """Create a modular CrawlerRunConfig with robots.txt & request auditing."""
    return CrawlerRunConfig(
        extraction_strategy=extraction_strategy,
        markdown_generator=markdown_generator or build_markdown_generator(),
        proxy_config=proxy_config,
        proxy_rotation_strategy=proxy_rotation_strategy,
        cache_mode=cache_mode,
        check_robots_txt=check_robots_txt,
        capture_network_requests=capture_network_requests,
        word_count_threshold=word_count_threshold,
        excluded_tags=excluded_tags if excluded_tags is not None else ["nav", "footer", "aside"],
        remove_overlay_elements=remove_overlay_elements,
        verbose=verbose,
    )


def build_dispatcher(
    *,
    max_session_permit: int = 2,
    base_delay: tuple[float, float] = (2.0, 5.0),
    max_delay: float = 60.0,
    max_retries: int = 3,
) -> MemoryAdaptiveDispatcher:
    """Create a MemoryAdaptiveDispatcher with human-like pacing and backoff."""
    return MemoryAdaptiveDispatcher(
        max_session_permit=max_session_permit,
        rate_limiter=RateLimiter(
            base_delay=base_delay,
            max_delay=max_delay,
            max_retries=max_retries,
            rate_limit_codes=[429, 503],
        ),
    )
