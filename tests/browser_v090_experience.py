"""v0.9.0 grade pages, pathway narrowing, persistence, and PDF export checks."""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ.get("PLANNER_URL", "http://127.0.0.1:4173/")
CHROMIUM = os.environ.get("CHROMIUM_PATH", "/opt/pw-browsers/chromium-1228/chrome-linux64/chrome")


def wait_ready(page, path=""):
    page.goto(BASE + path, wait_until="networkidle")
    page.wait_for_function("window.PlannerApp && window.PlannerApp.state.planner")


def main():
    errors = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=CHROMIUM, headless=True)
        context = browser.new_context(viewport={"width": 1440, "height": 1000})
        page = context.new_page()
        page.on("console", lambda message: errors.append(f"console {message.type}: {message.text}") if message.type == "error" else None)
        page.on("pageerror", lambda error: errors.append(f"pageerror: {error}"))

        wait_ready(page)
        page.evaluate("localStorage.clear()")
        page.reload(wait_until="networkidle")
        page.wait_for_function("window.PlannerApp && window.PlannerApp.state.planner")
        assert page.locator("#catalog-count").inner_text() == "219"
        assert page.locator(".year-card").count() == 4

        # Every grade is a distinct page with a focused schedule and active navigation state.
        for grade in (9, 10, 11, 12):
            wait_ready(page, f"grade-{grade}.html")
            assert page.locator("body").get_attribute("data-planner-view") == str(grade)
            assert page.locator(".year-card").count() == 1
            assert page.locator(".year-head h3").inner_text() == f"Grade {grade}"
            assert page.locator(f'[data-page-grade="{grade}"]').get_attribute("aria-current") == "page"
            assert page.locator("#grade-filter").is_disabled()
            assert page.locator("#pathway-filter").input_value() == "recommended"

        # The recommended view is meaningfully narrower, but search still reaches the full grade catalog.
        wait_ready(page, "grade-9.html")
        recommended_count = int(page.locator("#catalog-count").inner_text())
        page.locator("#pathway-filter").select_option("all")
        all_grade_count = int(page.locator("#catalog-count").inner_text())
        assert 0 < recommended_count < all_grade_count < 219
        page.fill("#course-search", "Ceramics 2")
        assert page.locator('[data-course="8362"]').count() == 1
        assert page.locator('[data-course="8362"] em').inner_text() in {"PREREQUISITE NEEDED", "APPROVAL NEEDED"}

        # A named plan can be saved, cleared, reopened, and continued.
        wait_ready(page, "comprehensive-plan.html")
        page.locator("#load-starter").click()
        page.wait_for_timeout(1200)
        placed_before = page.locator(".course-tile").count()
        assert placed_before >= 12
        page.locator("#saved-plans").click()
        page.fill("#plan-name", "College planning draft")
        page.locator("#save-plan-form button").click()
        assert page.locator(".saved-plan-row").count() == 1
        page.locator("#saved-plans-close").click()
        page.once("dialog", lambda dialog: dialog.accept())
        page.locator("#clear-plan").click()
        assert page.locator(".course-tile").count() == 0
        page.locator("#saved-plans").click()
        page.locator('[data-load-plan]').click()
        assert page.locator(".course-tile").count() == placed_before

        # Saved state follows the student across grade pages.
        wait_ready(page, "grade-10.html")
        assert page.locator(".course-tile").count() >= 1

        # Export builds six student-friendly print pages and invokes PDF/print, never a JSON download.
        wait_ready(page, "comprehensive-plan.html")
        page.evaluate("window.__printed = false; window.print = () => { window.__printed = true; }")
        page.locator("#export-plan").click()
        page.wait_for_timeout(100)
        assert page.evaluate("window.__printed") is True
        assert page.locator("#pdf-sheet .pdf-page").count() == 6
        assert "Grade 12 course plan" in page.locator("#pdf-sheet").inner_text()
        assert "Credit and requirement summary" in page.locator("#pdf-sheet").inner_text()

        # Mobile pages remain within the viewport and preserve a visible page selector.
        mobile = context.new_page()
        mobile.set_viewport_size({"width": 390, "height": 844})
        wait_ready(mobile, "grade-11.html")
        assert mobile.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2")
        assert mobile.locator(".plan-pages").is_visible()

        assert not errors, "\n".join(errors)
        context.close()
        browser.close()
    print("v0.9.0 experience regression passed.")


if __name__ == "__main__":
    main()
