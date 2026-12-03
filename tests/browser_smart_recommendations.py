"""v1.0 smart course recommendation behavior and explanation checks."""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ.get("PLANNER_URL", "http://127.0.0.1:4173/")
CHROMIUM = os.environ.get("CHROMIUM_PATH", "/opt/pw-browsers/chromium-1228/chrome-linux64/chrome")


def main():
    errors = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=CHROMIUM, headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.on("console", lambda message: errors.append(f"console {message.type}: {message.text}") if message.type == "error" else None)
        page.on("pageerror", lambda error: errors.append(f"pageerror: {error}"))
        page.goto(BASE + "grade-9.html", wait_until="networkidle")
        page.evaluate("localStorage.clear()")
        page.reload(wait_until="networkidle")
        page.wait_for_function("window.PlannerApp && window.PlannerApp.state.planner")

        # Default recommendations are curated, explained, and graduation-aware.
        assert page.locator("#pathway-filter").input_value() == "recommended"
        assert page.locator("#recommendation-insights").is_visible()
        assert "SMART MATCH SUMMARY" in page.locator("#recommendation-insights").inner_text()
        recommended_count = int(page.locator("#catalog-count").inner_text())
        page.locator("#pathway-filter").select_option("all")
        all_count = int(page.locator("#catalog-count").inner_text())
        assert 0 < recommended_count < all_count

        page.locator("#pathway-filter").select_option("recommended")
        navigate = page.locator('[data-course="9000"]')
        assert navigate.count() == 1
        assert "PLAN PRIORITY" in navigate.inner_text()
        assert "Required Grade 9 Navigate 9" in navigate.inner_text()

        # Completed middle-school coursework immediately creates direct sequence matches.
        page.locator("#starting-math").select_option("2915")
        page.locator("#pathway-filter").select_option("sequence")
        python = page.locator('[data-course="2000"]')
        java = page.locator('[data-course="2004"]')
        assert python.count() == 1 and java.count() == 1
        assert "Direct next course in sequence" in python.inner_text()
        assert "RECOMMENDED NEXT" in python.inner_text()

        # Search always exposes blocked courses with a concrete missing-step explanation.
        page.fill("#course-search", "Ceramics 2")
        ceramics = page.locator('[data-course="8362"]')
        assert ceramics.count() == 1
        assert "needs:" in ceramics.inner_text().lower()
        assert ceramics.locator("em").inner_text() in {"PREREQUISITE NEEDED", "APPROVAL NEEDED"}

        # Selecting a priority removes it from future best-match results and updates summaries.
        page.fill("#course-search", "")
        page.locator("#pathway-filter").select_option("recommended")
        page.locator('[data-course="9000"]').click()
        assert "recommendation check" in page.locator("#dialog-recommendation").inner_text().lower()
        page.locator("#confirm-placement").click()
        page.wait_for_timeout(250)
        assert page.locator('[data-course="9000"]').count() == 0
        assert page.locator(".course-tile").count() == 1
        assert page.locator("#recommendation-insights").is_visible()

        # A populated four-year plan still produces focused choices on every grade page.
        page.goto(BASE + "comprehensive-plan.html", wait_until="networkidle")
        page.wait_for_function("window.PlannerApp && window.PlannerApp.state.planner")
        page.locator("#load-starter").click()
        page.wait_for_timeout(1200)
        for grade in (9, 10, 11, 12):
            page.goto(BASE + f"grade-{grade}.html", wait_until="networkidle")
            page.wait_for_function("window.PlannerApp && window.PlannerApp.state.planner")
            assert page.locator("#pathway-filter").input_value() == "recommended"
            assert int(page.locator("#catalog-count").inner_text()) > 0
            assert page.locator("#recommendation-insights").is_visible()

        assert not errors, "\n".join(errors)
        browser.close()
    print("Smart recommendation browser regression passed.")


if __name__ == "__main__":
    main()
