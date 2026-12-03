"""v1.1.1 natural-height schedule and responsive workspace regression."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = os.environ.get("PLANNER_URL", "http://127.0.0.1:4173/")
CHROMIUM = os.environ.get("CHROMIUM_PATH", "/opt/pw-browsers/chromium-1228/chrome-linux64/chrome")
OUT = Path(__file__).resolve().parent


def css(page, selector, prop):
    return page.locator(selector).evaluate("(node, prop) => getComputedStyle(node)[prop]", prop)


def open_planner(page, path, starter=True):
    page.goto(BASE + path, wait_until="networkidle")
    page.wait_for_function("window.PlannerApp && window.PlannerApp.state.planner")
    if starter:
        page.click("#load-starter")
        page.wait_for_timeout(250)
    page.locator("#planner").evaluate("node => node.scrollIntoView({block: 'start'})")
    page.wait_for_timeout(350)


def metrics(page):
    return page.evaluate("""
    () => {
      const read = selector => {
        const node = document.querySelector(selector);
        const box = node.getBoundingClientRect();
        return {
          x: box.x, top: box.top, bottom: box.bottom, width: box.width, height: box.height,
          clientHeight: node.clientHeight, scrollHeight: node.scrollHeight,
          clientWidth: node.clientWidth, scrollWidth: node.scrollWidth,
          scrollTop: node.scrollTop, overflowY: getComputedStyle(node).overflowY,
          position: getComputedStyle(node).position
        };
      };
      return {
        shell: read('.planner-shell'), catalog: read('.catalog-panel'),
        schedule: read('.schedule-panel'), year: read('.year-card'),
        pageY: window.scrollY, pageHeight: document.documentElement.scrollHeight,
        rootScroll: document.documentElement.scrollWidth,
        rootClient: document.documentElement.clientWidth,
        yearCount: document.querySelectorAll('.year-card').length,
        blockCount: document.querySelectorAll('.year-card:first-child .block-label').length,
        cellCount: document.querySelectorAll('.year-card:first-child .grid-cell').length
      };
    }
    """)


def assert_complete_natural_schedule(page):
    m = metrics(page)
    assert m["schedule"]["overflowY"] == "visible", m
    assert m["schedule"]["scrollHeight"] <= m["schedule"]["clientHeight"] + 1, m
    assert m["year"]["bottom"] <= m["schedule"]["bottom"] + 1, m
    assert m["blockCount"] == 4, m
    assert m["cellCount"] == 32, m
    return m


def assert_desktop(page, width, height, screenshot_name):
    open_planner(page, "grade-9.html")
    page.select_option("#pathway-filter", "all")
    page.wait_for_timeout(200)
    assert int(page.locator("#catalog-count").inner_text()) > 30
    assert page.locator("#course-results .course-card").count() > 30
    before = assert_complete_natural_schedule(page)

    assert before["catalog"]["overflowY"] == "auto", before
    assert before["catalog"]["position"] == "sticky", before
    assert 675 <= before["catalog"]["height"] <= 785, before
    assert abs(before["catalog"]["height"] - before["schedule"]["height"]) <= 65, before
    assert before["schedule"]["x"] > before["catalog"]["x"], before
    assert before["rootScroll"] <= before["rootClient"] + 1, before

    # Browsing courses stays in the library; the page and full-height schedule do not move.
    cat = page.locator(".catalog-panel")
    box = cat.bounding_box()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    for _ in range(4):
        page.mouse.wheel(0, 180)
    page.wait_for_timeout(150)
    after = metrics(page)
    assert after["catalog"]["scrollTop"] > 400, after
    assert abs(after["pageY"] - before["pageY"]) <= 2, (before, after)
    assert after["schedule"]["scrollTop"] == 0, after
    assert abs(after["schedule"]["top"] - before["schedule"]["top"]) <= 2, (before, after)

    # The final library card remains fully reachable without adding a schedule scroller.
    cat.evaluate("node => { node.style.scrollBehavior = 'auto'; node.scrollTop = node.scrollHeight; }")
    page.wait_for_timeout(100)
    final = page.evaluate("""
    () => {
      const panel = document.querySelector('.catalog-panel').getBoundingClientRect();
      const card = document.querySelector('#course-results .course-card:last-child').getBoundingClientRect();
      return {panelTop:panel.top, panelBottom:panel.bottom, cardTop:card.top, cardBottom:card.bottom};
    }
    """)
    assert final["cardTop"] >= final["panelTop"] - 1, final
    assert final["cardBottom"] <= final["panelBottom"] - 8, final

    # Auto-placement remains usable after library scrolling.
    cat.evaluate("node => node.scrollTop = 0")
    page.fill("#course-search", "Sculpture")
    page.locator('.course-card-main[data-course="8365"]').click()
    page.wait_for_timeout(250)
    assert page.locator(".course-tile").count() >= 1
    assert_complete_natural_schedule(page)

    page.screenshot(path=str(OUT / screenshot_name), full_page=False)


def assert_comprehensive_page(page):
    open_planner(page, "comprehensive-plan.html")
    m = metrics(page)
    assert m["yearCount"] == 4, m
    assert m["schedule"]["overflowY"] == "visible", m
    assert m["schedule"]["scrollHeight"] <= m["schedule"]["clientHeight"] + 1, m
    assert m["schedule"]["height"] > 2100, m
    last = page.locator(".year-card").last
    last.scroll_into_view_if_needed()
    page.wait_for_timeout(100)
    geometry = last.evaluate("node => { const r=node.getBoundingClientRect(); return {top:r.top,bottom:r.bottom,height:r.height}; }")
    assert geometry["height"] > 470, geometry
    assert geometry["top"] < page.viewport_size["height"], geometry
    assert geometry["bottom"] > 0, geometry
    page.screenshot(path=str(OUT / "planner-comprehensive-natural-height.png"), full_page=False)


def assert_narrow(page, name, screenshot_name):
    open_planner(page, "grade-9.html")
    m = assert_complete_natural_schedule(page)
    assert m["rootScroll"] <= m["rootClient"] + 1, f"{name}: horizontal overflow {m}"
    assert m["catalog"]["overflowY"] == "auto", m
    assert 535 <= m["catalog"]["height"] <= 705, m
    assert m["catalog"]["bottom"] <= m["schedule"]["top"] + 1, m
    assert css(page, ".search-field", "minHeight") != "0px"

    # Library and planner both remain reachable in normal page flow.
    page.locator(".schedule-panel").scroll_into_view_if_needed()
    page.wait_for_timeout(100)
    assert page.locator(".schedule-panel").bounding_box()["height"] >= 720
    page.screenshot(path=str(OUT / screenshot_name), full_page=False)


def main():
    errors = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=CHROMIUM, headless=True)

        for width, height, screenshot in [
            (1440, 900, "planner-expanded-desktop.png"),
            (1280, 650, "planner-expanded-laptop.png"),
            (1280, 560, "planner-expanded-short-height.png"),
        ]:
            page = browser.new_page(viewport={"width": width, "height": height})
            page.on("console", lambda message: errors.append(f"console {message.type}: {message.text}") if message.type == "error" else None)
            page.on("pageerror", lambda error: errors.append(f"pageerror: {error}"))
            assert_desktop(page, width, height, screenshot)
            page.close()

        page = browser.new_page(viewport={"width": 1440, "height": 900})
        assert_comprehensive_page(page)
        page.close()

        for name, width, height, screenshot in [
            ("zoom-width", 960, 800, "planner-expanded-zoom-width.png"),
            ("tablet", 768, 1024, "planner-expanded-tablet.png"),
            ("mobile", 390, 844, "planner-expanded-mobile.png"),
        ]:
            context = browser.new_context(viewport={"width": width, "height": height}, has_touch=name in {"tablet", "mobile"})
            page = context.new_page()
            page.on("console", lambda message: errors.append(f"console {message.type}: {message.text}") if message.type == "error" else None)
            page.on("pageerror", lambda error: errors.append(f"pageerror: {error}"))
            assert_narrow(page, name, screenshot)
            context.close()

        assert not errors, "\n".join(errors)
        browser.close()
    print("v1.1.1 natural-height schedule and responsive workspace regression passed.")


if __name__ == "__main__":
    main()
