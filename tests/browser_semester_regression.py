"""Focused browser regression for 18-week MP1-MP2 / MP3-MP4 selection."""
import os
from playwright.sync_api import sync_playwright

URL = os.environ.get("PLANNER_URL", "http://127.0.0.1:4173/")
CHROMIUM = os.environ.get("CHROMIUM_PATH", "/opt/pw-browsers/chromium-1228/chrome-linux64/chrome")
EDGE = os.environ.get("EDGE_PATH", "/usr/bin/microsoft-edge")


def attach_error_capture(page, errors):
    page.on("console", lambda message: errors.append(f"console {message.type}: {message.text}") if message.type == "error" else None)
    page.on("pageerror", lambda error: errors.append(f"pageerror: {error}"))


def ready_page(browser, viewport, errors):
    context = browser.new_context(viewport=viewport)
    page = context.new_page()
    attach_error_capture(page, errors)
    page.goto(URL, wait_until="networkidle")
    page.wait_for_function("window.PlannerApp && window.PlannerApp.state.planner")
    return context, page


def open_course(page, code, search):
    page.fill("#course-search", search)
    page.locator(f'[data-course-details="{code}"]').click()


def add_course(page, code, search, grade, variant, block=1):
    open_course(page, code, search)
    page.locator("#placement-grade").select_option(str(grade))
    page.locator("#placement-block").select_option(str(block))
    page.locator("#placement-variant").select_option(str(variant))
    assert page.locator("#placement-variant").input_value() == str(variant)
    page.locator("#confirm-placement").click()
    page.wait_for_timeout(100)


def placements(page):
    return page.evaluate("window.PlannerApp.state.planner.snapshot().plan.placements")


def run_full_suite(browser, errors):
    for grade in (9, 10, 11, 12):
        context, page = ready_page(browser, {"width": 1440, "height": 1000}, errors)
        add_course(page, "8551", "Art 1", grade, 0)
        add_course(page, "8361", "Ceramics 1", grade, 1)
        rows = placements(page)
        assert [(row["courseCode"], row["periods"], row["block"]) for row in rows] == [
            ("8551", [1, 2], 1),
            ("8361", [3, 4], 1),
        ]
        assert float(page.locator("#credit-total").inner_text()) == 2

        # Moving the spring course into the occupied fall space must fail and remain transactional.
        page.locator(f'.course-tile[data-record="{rows[1]["id"]}"]').click()
        page.locator("#placement-variant").select_option("0")
        page.locator("#confirm-placement").click()
        assert page.locator("#message-dialog").is_visible()
        assert "already occupied" in page.locator("#message-title").inner_text().lower()
        assert placements(page)[1]["periods"] == [3, 4]
        page.locator("#message-close").click()
        page.locator("#course-dialog .dialog-close").click()
        context.close()

    # Prerequisite enforcement remains intact.
    context, page = ready_page(browser, {"width": 1440, "height": 1000}, errors)
    add_course(page, "8362", "Ceramics 2", 9, 1)
    assert page.locator("#message-dialog").is_visible()
    assert "prerequisite" in page.locator("#message-title").inner_text().lower()
    assert placements(page) == []
    context.close()

    # Responsive widths must preserve selection and avoid page-level overflow.
    for width, height in ((390, 844), (768, 900), (1440, 1000)):
        context, page = ready_page(browser, {"width": width, "height": height}, errors)
        open_course(page, "8551", "Art 1")
        page.locator("#placement-variant").select_option("1")
        assert page.locator("#placement-variant").input_value() == "1"
        assert "MP3" in page.locator("#placement-variant option:checked").inner_text()
        page.locator("#course-dialog .dialog-close").click()
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2")
        context.close()


def run_edge_smoke(browser, errors):
    context, page = ready_page(browser, {"width": 1366, "height": 768}, errors)
    add_course(page, "8551", "Art 1", 10, 1)
    rows = placements(page)
    assert len(rows) == 1 and rows[0]["periods"] == [3, 4]
    context.close()


def main():
    errors = []
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch(executable_path=CHROMIUM, headless=True)
        run_full_suite(chromium, errors)
        chromium.close()

        edge = playwright.chromium.launch(executable_path=EDGE, headless=True)
        run_edge_smoke(edge, errors)
        edge.close()

    assert not errors, "\n".join(errors)
    print("Browser semester regression passed in Chromium and Microsoft Edge.")


if __name__ == "__main__":
    main()
