"""Minimal Crawl4AI smoke-test runner using modular configuration."""

from __future__ import annotations

import asyncio
import sys

from crawl4ai import AsyncWebCrawler

from crawler_config import build_browser_config, build_run_config


async def crawl_page(url: str) -> None:
    """Crawl a single URL and print its clean Markdown output."""
    browser_cfg = build_browser_config(headless=True, verbose=False)
    run_cfg = build_run_config(verbose=False)

    # To plug in LLM extraction, proxies, or CSS extraction later, pass them into
    # build_run_config(...) / build_browser_config(...) without changing this runner:
    #
    #   from crawl4ai import LLMConfig, LLMExtractionStrategy, ProxyConfig
    #   llm_strategy = LLMExtractionStrategy(
    #       llm_config=LLMConfig(provider="openai/gpt-4o-mini", api_token="..."),
    #       instruction="Extract key entities and summary as JSON.",
    #   )
    #   run_cfg = build_run_config(
    #       extraction_strategy=llm_strategy,
    #       proxy_config=ProxyConfig(server="http://proxy.example.com:8080"),
    #   )

    async with AsyncWebCrawler(config=browser_cfg) as crawler:
        result = await crawler.arun(url=url, config=run_cfg)

    if not result.success:
        raise RuntimeError(f"Crawl failed for {url}: {result.error_message}")

    print(f"=== Crawled: {result.url} ===")
    print(result.markdown)


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    target_url = sys.argv[1] if len(sys.argv) > 1 else "https://example.com"
    asyncio.run(crawl_page(target_url))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
