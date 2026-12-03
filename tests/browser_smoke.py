"""Browser smoke test for the CB West comprehensive planner.

Start a local server first: python3 -m http.server 4173
Optional environment variables:
  PLANNER_URL=http://127.0.0.1:4173/
  CHROMIUM_PATH=/path/to/chromium
"""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

URL = os.environ.get("PLANNER_URL", "http://127.0.0.1:4173/")
CHROMIUM = os.environ.get("CHROMIUM_PATH", "/opt/pw-browsers/chromium-1228/chrome-linux64/chrome")
OUT = Path(__file__).resolve().parent


def attach_error_capture(page, errors):
    page.on("console", lambda message: errors.append(f"console {message.type}: {message.text}") if message.type == "error" else None)
    page.on("pageerror", lambda error: errors.append(f"pageerror: {error}"))


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=CHROMIUM, headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        errors = []
        attach_error_capture(page, errors)
        page.goto(URL, wait_until="networkidle")
        page.wait_for_function("window.PlannerApp && window.PlannerApp.state.planner")

        assert page.locator("#catalog-count").inner_text() == "219"
        assert "NOT SATISFIED" in page.locator("#outcome-chip").inner_text()

        # Valid placement.
        page.fill("#course-search", "Navigate 9")
        page.locator('[data-course="9000"]').click()
        page.locator("#confirm-placement").click()
        page.wait_for_timeout(200)
        assert page.locator(".course-tile").count() == 1

        # Invalid prerequisite must be transactional.
        page.fill("#course-search", "Calculus BC")
        page.locator('[data-course="2200"]').click()
        page.locator("#confirm-placement").click()
        page.wait_for_timeout(200)
        assert page.locator("#message-dialog").is_visible()
        assert page.locator(".course-tile").count() == 1
        page.locator("#message-close").click()
        page.locator("#course-dialog .dialog-close").click()

        # Individual record removal.
        page.locator('.course-tile[data-record]').click()
        page.locator("#remove-course-dialog").click()
        assert page.locator(".course-tile").count() == 0

        # Full interaction and dashboard rendering.
        page.locator("#load-starter").click()
        page.wait_for_timeout(1500)
        assert page.locator(".course-tile").count() >= 12
        assert float(page.locator("#credit-total").inner_text()) > 10
        page.locator("#track-select").select_option("mbit")
        assert page.locator("#mbit-confirm-wrap").is_visible()
        page.screenshot(path=str(OUT / "planner-starter.png"), full_page=True)

        # Mobile must not create page-level horizontal overflow.
        mobile = browser.new_page(viewport={"width": 390, "height": 844})
        attach_error_capture(mobile, errors)
        mobile.goto(URL, wait_until="networkidle")
        mobile.wait_for_function("window.PlannerApp && window.PlannerApp.state.planner")
        assert mobile.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2")
        mobile.screenshot(path=str(OUT / "planner-mobile.png"), full_page=True)

        assert not errors, "\n".join(errors)
        browser.close()
    print("Browser smoke test passed.")


if __name__ == "__main__":
    main()
