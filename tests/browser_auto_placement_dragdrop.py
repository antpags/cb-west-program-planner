"""Browser regression for v1.1 auto-placement and exact-cell drag/drop."""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ.get("PLANNER_URL", "http://127.0.0.1:4173/")
CHROMIUM = os.environ.get("CHROMIUM_PATH", "/opt/pw-browsers/chromium-1228/chrome-linux64/chrome")
EDGE = os.environ.get("EDGE_PATH", "/usr/bin/microsoft-edge")


def ready(browser, path="comprehensive-plan.html"):
    context = browser.new_context(viewport={"width": 1440, "height": 1000})
    page = context.new_page()
    errors = []
    page.on("console", lambda message: errors.append(f"console {message.type}: {message.text}") if message.type == "error" else None)
    page.on("pageerror", lambda error: errors.append(f"pageerror: {error}"))
    page.goto(BASE + path, wait_until="networkidle")
    page.evaluate("localStorage.clear()")
    page.reload(wait_until="networkidle")
    page.wait_for_function("window.PlannerApp && window.PlannerApp.state.planner")
    return context, page, errors


def placements(page):
    return page.evaluate("window.PlannerApp.state.planner.snapshot().plan.placements")


def target(page, grade, block, mp, cycle="A"):
    return page.locator(f'[data-drop-grade="{grade}"][data-drop-block="{block}"][data-drop-mp="{mp}"][data-drop-cycle="{cycle}"]')


def html5_drag(page, source_selector, grade, block, mp, cycle="A"):
    target_selector = f'[data-drop-grade="{grade}"][data-drop-block="{block}"][data-drop-mp="{mp}"][data-drop-cycle="{cycle}"]'
    page.evaluate(
        """([sourceSelector, targetSelector]) => {
          const source = document.querySelector(sourceSelector);
          const target = document.querySelector(targetSelector);
          if (!source || !target) throw new Error('Drag source or target was not found.');
          const dataTransfer = new DataTransfer();
          source.dispatchEvent(new DragEvent('dragstart', {bubbles:true, cancelable:true, dataTransfer}));
          target.dispatchEvent(new DragEvent('dragenter', {bubbles:true, cancelable:true, dataTransfer}));
          target.dispatchEvent(new DragEvent('dragover', {bubbles:true, cancelable:true, dataTransfer}));
          target.dispatchEvent(new DragEvent('drop', {bubbles:true, cancelable:true, dataTransfer}));
          source.dispatchEvent(new DragEvent('dragend', {bubbles:true, cancelable:true, dataTransfer}));
        }""",
        [source_selector, target_selector],
    )


def run_suite(browser):
    context, page, errors = ready(browser)

    # Selecting a course now auto-places it; complementary semesters share a block.
    page.fill("#course-search", "Art 1")
    page.locator('[data-course="8551"]').click()
    page.fill("#course-search", "Ceramics 1")
    page.locator('[data-course="8361"]').click()
    rows = placements(page)
    assert [(row["block"], row["periods"]) for row in rows] == [(1, [1, 2]), (1, [3, 4])]

    # A catalog drag uses the exact Grade/Block/MP cell as the intended placement.
    page.fill("#course-search", "Introduction to Ceramics")
    html5_drag(page, '[data-drag-course="8360"]', 9, 2, 3, "A")
    added = placements(page)[-1]
    assert added["grade"] == 9 and added["block"] == 2 and added["periods"] == [3]

    # Existing tiles are draggable; moving to another grade and semester is transactional.
    html5_drag(page, f'.course-tile[data-record="{rows[0]["id"]}"]', 10, 4, 4, "A")
    moved = next(row for row in placements(page) if row["id"] == rows[0]["id"])
    assert moved["grade"] == 10 and moved["block"] == 4 and moved["periods"] == [3, 4]

    # An invalid grade target gives feedback and leaves the plan unchanged.
    before = placements(page)
    page.fill("#course-search", "Navigate 9")
    html5_drag(page, '[data-drag-course="9000"]', 10, 1, 1, "A")
    assert page.locator("#message-dialog").is_visible()
    assert "not valid" in page.locator("#message-title").inner_text().lower()
    assert placements(page) == before

    assert not errors, "\n".join(errors)
    context.close()

    # Fixed A/B courses honor the B-row drop target.
    context, page, errors = ready(browser, "grade-11.html")
    page.locator("#pathway-filter").select_option("all")
    page.fill("#course-search", "Digital Art 1")
    html5_drag(page, '[data-drag-course="8564S"]', 11, 2, 1, "B")
    row = placements(page)[0]
    assert row["format"] == "ab" and row["cycles"] == ["B"] and row["block"] == 2 and row["periods"] == [1, 2]
    assert not errors, "\n".join(errors)
    context.close()


def main():
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch(executable_path=CHROMIUM, headless=True)
        run_suite(chromium)
        chromium.close()

        edge = playwright.chromium.launch(executable_path=EDGE, headless=True)
        context, page, errors = ready(edge, "grade-9.html")
        page.locator("#pathway-filter").select_option("all")
        page.fill("#course-search", "Navigate 9")
        page.locator('[data-course="9000"]').click()
        assert len(placements(page)) == 1
        assert not errors, "\n".join(errors)
        context.close()
        edge.close()
    print("Auto-placement and drag/drop browser regression passed in Chromium and Microsoft Edge.")


if __name__ == "__main__":
    main()
