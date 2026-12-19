"""Browser automation via Playwright.

Launches Firefox/Chrome/Chromium, navigates to URLs, clicks, types,
extracts text, and takes screenshots. All operations are sandboxed to
the local desktop browser instance.
"""

from __future__ import annotations

import logging

logger = logging.getLogger(__name__)


class Browser:
    """Playwright-driven browser automation."""

    def __init__(self) -> None:
        self._playwright = None
        self._browser = None
        self._page = None
        self._available = self._check_availability()

    def _check_availability(self) -> bool:
        try:
            import playwright  # noqa: F401
            return True
        except ImportError:
            logger.warning("playwright not installed; browser automation unavailable")
            return False

    def is_available(self) -> bool:
        return self._available

    def launch(self, browser_name: str = "firefox", headless: bool = False) -> bool:
        """Launch a browser instance."""
        if not self._available:
            logger.error("playwright not available; cannot launch browser")
            return False
        try:
            from playwright.sync_api import sync_playwright

            self._playwright = sync_playwright().start()
            browser_map = {
                "firefox": self._playwright.firefox,
                "chrome": self._playwright.chromium,
                "chromium": self._playwright.chromium,
            }
            browser_launcher = browser_map.get(browser_name.lower(), self._playwright.firefox)
            self._browser = browser_launcher.launch(headless=headless)
            self._page = self._browser.new_page()
            logger.info("Launched %s browser (headless=%s)", browser_name, headless)
            return True
        except Exception as exc:  # noqa: BLE001
            logger.error("Failed to launch browser: %s", exc)
            self._browser = None
            self._page = None
            return False

    def navigate(self, url: str) -> bool:
        """Navigate to a URL."""
        if self._page is None:
            logger.error("no browser page; call launch() first")
            return False
        try:
            self._page.goto(url, wait_until="domcontentloaded", timeout=30000)
            logger.info("Navigated to %s", url)
            return True
        except Exception as exc:  # noqa: BLE001
            logger.error("Failed to navigate to %s: %s", url, exc)
            return False

    def click(self, selector: str) -> bool:
        """Click an element matching a CSS selector."""
        if self._page is None:
            return False
        try:
            self._page.click(selector, timeout=10000)
            logger.info("Clicked %s", selector)
            return True
        except Exception as exc:  # noqa: BLE001
            logger.error("Failed to click %s: %s", selector, exc)
            return False

    def type(self, selector: str, text: str) -> bool:
        """Type text into an element matching a CSS selector."""
        if self._page is None:
            return False
        try:
            self._page.fill(selector, text)
            logger.info("Typed into %s", selector)
            return True
        except Exception as exc:  # noqa: BLE001
            logger.error("Failed to type into %s: %s", selector, exc)
            return False

    def get_text(self, selector: str) -> str:
        """Get text content of an element matching a CSS selector."""
        if self._page is None:
            return ""
        try:
            return self._page.text_content(selector, timeout=10000) or ""
        except Exception as exc:  # noqa: BLE001
            logger.error("Failed to get text from %s: %s", selector, exc)
            return ""

    def screenshot(self) -> str | None:
        """Take a screenshot and return it as base64 JPEG."""
        if self._page is None:
            return None
        try:
            import base64

            png_bytes = self._page.screenshot(full_page=False)
            return base64.b64encode(png_bytes).decode("ascii")
        except Exception as exc:  # noqa: BLE001
            logger.error("Failed to take screenshot: %s", exc)
            return None

    def close(self) -> None:
        """Close the browser and stop Playwright."""
        try:
            if self._browser is not None:
                self._browser.close()
        except Exception:  # noqa: BLE001
            pass
        try:
            if self._playwright is not None:
                self._playwright.stop()
        except Exception:  # noqa: BLE001
            pass
        self._browser = None
        self._page = None
        self._playwright = None
