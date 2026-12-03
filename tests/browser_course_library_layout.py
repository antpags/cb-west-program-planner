"""v1.0.2 dual-pane Course Library scrolling and responsive regression."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = os.environ.get("PLANNER_URL", "http://127.0.0.1:4173/")
CHROMIUM = os.environ.get("CHROMIUM_PATH", "/opt/pw-browsers/chromium-1228/chrome-linux64/chrome")
OUT = Path(__file__).resolve().parent


def css(page, selector, prop):
    return page.locator(selector).evaluate("(node, prop) => getComputedStyle(node)[prop]", prop)


def open_planner(page, path):
    page.goto(BASE + path, wait_until="networkidle")
    page.wait_for_function("window.PlannerApp && window.PlannerApp.state.planner")
    page.locator("#planner").evaluate("node => node.scrollIntoView({block: 'start'})")
    page.wait_for_timeout(700)


def pane_metrics(page):
    return page.evaluate("""
    () => {
      const shell = document.querySelector('.planner-shell').getBoundingClientRect();
      const catalog = document.querySelector('.catalog-panel');
      const schedule = document.querySelector('.schedule-panel');
      const cr = catalog.getBoundingClientRect();
      const sr = schedule.getBoundingClientRect();
      return {
        shell: {top:shell.top, bottom:shell.bottom, height:shell.height},
        catalog: {top:cr.top, bottom:cr.bottom, height:cr.height, scrollHeight:catalog.scrollHeight, clientHeight:catalog.clientHeight, scrollTop:catalog.scrollTop},
        schedule: {top:sr.top, bottom:sr.bottom, height:sr.height, scrollTop:schedule.scrollTop},
        pageY: window.scrollY,
        rootScroll: document.documentElement.scrollWidth,
        rootClient: document.documentElement.clientWidth
      };
    }
    """)


def assert_dual_pane(page, width, height, screenshot_name):
    open_planner(page, "comprehensive-plan.html")
    assert page.locator("#catalog-count").inner_text() == "219"
    assert page.locator("#course-results .course-card").count() == 219
    assert css(page, ".catalog-panel", "overflowY") == "auto"
    assert css(page, ".schedule-panel", "overflowY") == "auto"
    assert css(page, ".catalog-tools", "position") == "relative"
    assert css(page, ".catalog-panel", "overscrollBehaviorY") == "contain"

    before = pane_metrics(page)
    assert 460 <= before["catalog"]["height"] <= 825, before
    assert abs(before["catalog"]["height"] - before["schedule"]["height"]) <= 2, before
    assert before["catalog"]["scrollHeight"] > before["catalog"]["clientHeight"] * 2, before
    assert before["catalog"]["top"] >= 125, before
    assert before["catalog"]["bottom"] <= height + 2, before
    assert before["rootScroll"] <= before["rootClient"] + 1, before

    # Wheel/trackpad-style deltas over the library move only that pane.
    cat = page.locator(".catalog-panel")
    box = cat.bounding_box()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    for _ in range(4):
        page.mouse.wheel(0, 180)
    page.wait_for_timeout(150)
    after_wheel = pane_metrics(page)
    assert after_wheel["catalog"]["scrollTop"] > 400, after_wheel
    assert abs(after_wheel["pageY"] - before["pageY"]) <= 2, (before, after_wheel)
    assert abs(after_wheel["schedule"]["scrollTop"] - before["schedule"]["scrollTop"]) <= 1
    assert after_wheel["schedule"]["top"] >= 125 and after_wheel["schedule"]["bottom"] <= height + 2

    # Keyboard users can scroll the labeled Course Library region itself.
    cat.evaluate("node => node.scrollTop = 0")
    cat.focus()
    page.keyboard.press("End")
    page.wait_for_timeout(250)
    assert cat.evaluate("node => node.scrollTop") > 0

    # The final card is fully reachable, with bottom padding and no clipping.
    cat.evaluate("node => node.scrollTop = node.scrollHeight")
    page.wait_for_timeout(100)
    final_geometry = page.evaluate("""
    () => {
      const panel = document.querySelector('.catalog-panel').getBoundingClientRect();
      const card = document.querySelector('#course-results .course-card:last-child').getBoundingClientRect();
      return {panelTop:panel.top, panelBottom:panel.bottom, cardTop:card.top, cardBottom:card.bottom, cardHeight:card.height};
    }
    """)
    assert final_geometry["cardHeight"] > 55, final_geometry
    assert final_geometry["cardTop"] >= final_geometry["panelTop"] - 1, final_geometry
    assert final_geometry["cardBottom"] <= final_geometry["panelBottom"] - 8, final_geometry

    # Ctrl+K, filtering, keyboard selection, placement, and the visible schedule remain intact.
    page.locator("body").press("Control+k")
    assert page.locator("#course-search").evaluate("node => document.activeElement === node")
    page.fill("#course-search", "Navigate 9")
    page.locator('[data-course="9000"]').focus()
    page.locator('[data-course="9000"]').press("Enter")
    assert page.locator("#course-dialog").get_attribute("open") is not None
    page.locator("#confirm-placement").click()
    page.wait_for_timeout(250)
    assert page.locator(".course-tile").count() == 1
    post_add = pane_metrics(page)
    assert post_add["schedule"]["top"] >= 125 and post_add["schedule"]["bottom"] <= height + 2

    page.screenshot(path=str(OUT / screenshot_name), full_page=False)


def main():
    errors = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=CHROMIUM, headless=True)

        desktop_cases = [
            ("desktop", 1440, 900, "course-library-desktop.png"),
            ("short-laptop", 1280, 650, "course-library-laptop.png"),
        ]
        for name, width, height, screenshot in desktop_cases:
            page = browser.new_page(viewport={"width": width, "height": height})
            page.on("console", lambda message: errors.append(f"console {message.type}: {message.text}") if message.type == "error" else None)
            page.on("pageerror", lambda error: errors.append(f"pageerror: {error}"))
            assert_dual_pane(page, width, height, screenshot)
            page.close()

        # Zoom-width, tablet, mobile, and very short windows intentionally return to document flow.
        for name, width, height, screenshot in [
            ("zoom-width", 960, 800, "course-library-zoom-width.png"),
            ("tablet", 768, 1024, "course-library-tablet.png"),
            ("mobile", 390, 844, "course-library-mobile.png"),
            ("very-short", 1280, 560, "course-library-short-height.png"),
        ]:
            context = browser.new_context(viewport={"width": width, "height": height}, has_touch=name in {"tablet", "mobile"})
            page = context.new_page()
            page.on("console", lambda message: errors.append(f"console {message.type}: {message.text}") if message.type == "error" else None)
            page.on("pageerror", lambda error: errors.append(f"pageerror: {error}"))
            open_planner(page, "grade-9.html")
            metrics = pane_metrics(page)
            assert metrics["rootScroll"] <= metrics["rootClient"] + 1, f"{name}: horizontal overflow"
            assert page.locator("#course-results .course-card").count() > 0, f"{name}: no course cards"
            assert css(page, ".catalog-panel", "overflowY") == "visible", f"{name}: trapped library scroller"
            assert css(page, ".schedule-panel", "overflowY") == "visible", f"{name}: trapped planner scroller"
            assert css(page, ".catalog-panel", "position") == "relative"
            assert css(page, ".catalog-panel", "overscrollBehaviorY") == "auto"
            assert page.locator(".search-field").bounding_box()["height"] >= 44
            assert all(box["height"] >= 40 for box in [page.locator("#department-filter").bounding_box(), page.locator("#grade-filter").bounding_box(), page.locator("#pathway-filter").bounding_box()])
            if name in {"tablet", "mobile"}:
                page.locator("#course-search").tap()
                page.locator("#course-search").fill("Navigate 9")
                assert page.locator('[data-course="9000"]').count() == 1
            page.screenshot(path=str(OUT / screenshot), full_page=False)
            context.close()

        assert not errors, "\n".join(errors)
        browser.close()
    print("Course Library v1.0.2 dual-pane and responsive regression passed.")


if __name__ == "__main__":
    main()
