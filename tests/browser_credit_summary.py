"""Browser regression for the v1.2 transparent graduation-credit summary."""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ.get("PLANNER_URL", "http://127.0.0.1:4173/")
CHROMIUM = os.environ.get("CHROMIUM_PATH", "/opt/pw-browsers/chromium-1228/chrome-linux64/chrome")


def value(page, selector):
    return float(page.locator(selector).inner_text().replace("+", ""))


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=CHROMIUM, headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        errors = []
        page.on("console", lambda message: errors.append(f"console {message.type}: {message.text}") if message.type == "error" else None)
        page.on("pageerror", lambda error: errors.append(f"pageerror: {error}"))
        page.goto(BASE + "comprehensive-plan.html", wait_until="networkidle")
        page.evaluate("localStorage.clear()")
        page.reload(wait_until="networkidle")
        page.wait_for_function("window.PlannerApp && window.PlannerApp.state.planner")

        assert page.locator(".credit-total-row").get_by_text("Total planned credits").is_visible()
        assert page.locator(".requirements-card").get_by_text("Graduation-category progress").is_visible()
        assert page.locator(".category-explainer").is_visible()
        assert page.locator("#credit-total").inner_text() == "0.00"
        assert value(page, "#credit-minimum") == 27.25
        assert value(page, "#credit-additional") == 0
        assert page.locator("#credit-remaining-card").is_visible()
        assert value(page, "#credit-remaining") == 27.25

        # Success Plan checkbox states must recalculate independently.
        page.locator("#sp9").check()
        assert value(page, "#sp9-credit-total") == 0.25
        assert value(page, "#sp11-credit-total") == 0
        assert value(page, "#credit-total") == 0.25
        page.locator("#sp11").check()
        assert value(page, "#sp9-credit-total") == 0.25
        assert value(page, "#sp11-credit-total") == 0.25
        assert value(page, "#credit-total") == 0.5

        # A populated plan must maintain the displayed arithmetic identity.
        page.locator("#load-starter").click()
        page.wait_for_timeout(1200)
        course = value(page, "#course-credit-total")
        sp9 = value(page, "#sp9-credit-total")
        sp11 = value(page, "#sp11-credit-total")
        total = value(page, "#credit-equation-total")
        assert round(course + sp9 + sp11, 2) == total
        assert value(page, "#credit-total") == total
        assert page.locator(".progress-track").get_attribute("aria-valuetext")

        # The PDF carries the same non-ambiguous summary and equation.
        page.evaluate("window.PlannerApp.buildPdfSheet()")
        pdf_stats = page.locator(".pdf-cover-stats").inner_text()
        assert "projected credits" in pdf_stats
        assert "graduation minimum" in pdf_stats
        assert "additional credits" in pdf_stats
        assert page.locator(".pdf-credit-equation").count() == 1
        assert "scheduled courses" in page.locator(".pdf-credit-equation").inner_text()

        # Mobile layout must remain within the viewport.
        page.set_viewport_size({"width": 390, "height": 844})
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2")
        assert not errors, "\n".join(errors)
        browser.close()
    print("Transparent credit summary browser regression passed.")


if __name__ == "__main__":
    main()
