"""Responsive Course Library scrolling, filtering, keyboard, and layout regression."""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ.get("PLANNER_URL", "http://127.0.0.1:4173/")
CHROMIUM = os.environ.get("CHROMIUM_PATH", "/opt/pw-browsers/chromium-1228/chrome-linux64/chrome")
VIEWPORTS = [
    ("desktop", 1440, 900),
    ("short-laptop", 1280, 650),
    ("zoom-width", 960, 800),
    ("tablet", 768, 1024),
    ("mobile", 390, 844),
]


def css(page, selector, prop):
    return page.locator(selector).evaluate("(node, prop) => getComputedStyle(node)[prop]", prop)


def main():
    errors = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=CHROMIUM, headless=True)

        # The comprehensive view must expose the entire 219-course catalog without a nested scroller.
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.on("console", lambda message: errors.append(f"console {message.type}: {message.text}") if message.type == "error" else None)
        page.on("pageerror", lambda error: errors.append(f"pageerror: {error}"))
        page.goto(BASE + "comprehensive-plan.html", wait_until="networkidle")
        page.wait_for_function("window.PlannerApp && window.PlannerApp.state.planner")
        assert page.locator(".search-field kbd").count() == 0, "Mac shortcut badge is still present"
        assert page.locator("#catalog-count").inner_text() == "219"
        assert page.locator("#course-results .course-card").count() == 219
        assert css(page, "#course-results", "overflowY") == "visible"
        assert css(page, ".catalog-panel", "maxHeight") == "none"
        assert css(page, ".catalog-panel", "overflowY") == "visible"
        assert css(page, ".catalog-tools", "position") == "sticky"

        # The last catalog entry must be reachable with the page's primary scrollbar.
        last = page.locator("#course-results .course-card").last
        last.scroll_into_view_if_needed()
        box = last.bounding_box()
        assert box and box["y"] < 900 and box["y"] + box["height"] > 0
        assert page.evaluate("window.scrollY") > 0

        # Windows keyboard shortcut, filtering, and keyboard course selection remain functional.
        page.locator("body").press("Control+k")
        assert page.locator("#course-search").evaluate("node => document.activeElement === node")
        page.fill("#course-search", "Ceramics 2")
        assert page.locator("#course-results .course-card").count() == 1
        page.locator("#course-results .course-card").focus()
        page.locator("#course-results .course-card").press("Enter")
        assert page.locator("#course-dialog").get_attribute("open") is not None
        page.get_by_role("button", name="Close course dialog").click()
        page.fill("#course-search", "")
        page.locator("#department-filter").select_option(label="Mathematics")
        assert 0 < page.locator("#course-results .course-card").count() < 219
        page.close()

        # Responsive widths must have no page-level horizontal overflow or clipped result panes.
        for name, width, height in VIEWPORTS:
            page = browser.new_page(viewport={"width": width, "height": height})
            page.goto(BASE + "grade-9.html", wait_until="networkidle")
            page.wait_for_function("window.PlannerApp && window.PlannerApp.state.planner")
            metrics = page.evaluate("""
            () => ({
              rootScroll: document.documentElement.scrollWidth,
              rootClient: document.documentElement.clientWidth,
              resultsScroll: document.querySelector('#course-results').scrollHeight,
              resultsClient: document.querySelector('#course-results').clientHeight,
              cardCount: document.querySelectorAll('#course-results .course-card').length,
              summaryHeight: document.querySelector('#recommendation-insights').getBoundingClientRect().height,
              searchHeight: document.querySelector('.search-field').getBoundingClientRect().height,
              selectHeights: [...document.querySelectorAll('.filter-grid select')].map(node => node.getBoundingClientRect().height)
            })
            """)
            assert metrics["rootScroll"] <= metrics["rootClient"] + 1, f"{name}: horizontal overflow"
            assert metrics["cardCount"] > 0, f"{name}: no Grade 9 course cards"
            assert abs(metrics["resultsScroll"] - metrics["resultsClient"]) <= 1, f"{name}: nested result scrolling"
            assert metrics["summaryHeight"] <= 135, f"{name}: oversized recommendation summary"
            assert metrics["searchHeight"] >= 44, f"{name}: cramped search control"
            assert all(value >= 40 for value in metrics["selectHeights"]), f"{name}: cramped filter control"
            if name == "short-laptop":
                assert css(page, ".catalog-tools", "position") != "sticky", "short viewport should not pin large controls"
            if width <= 1100:
                assert css(page, ".catalog-panel", "position") == "relative"
            page.close()

        assert not errors, "\n".join(errors)
        browser.close()
    print("Course Library responsive layout and natural-scroll regression passed.")


if __name__ == "__main__":
    main()
