"""End-to-end credit-summary regression using the user's supplied 32-course plan."""
import json
import os
from playwright.sync_api import sync_playwright

BASE = os.environ.get("PLANNER_URL", "http://127.0.0.1:4173/")
CHROMIUM = os.environ.get("CHROMIUM_PATH", "/opt/pw-browsers/chromium-1228/chrome-linux64/chrome")

# Full-credit courses are placed before partial courses so automatic packing is
# deterministic and reproduces the supplied 27.00-credit schedule.
SUPPLIED_PLAN = {
    9: ["2540", "2640", "0920", "3920", "8551", "1920", "4501", "9000", "7051"],
    10: ["0020", "2645", "1120", "3020", "4502", "7061", "2003", "5062", "1163", "6264", "6161"],
    11: ["0120", "1022", "2141", "8552", "3120"],
    12: ["0220", "2541", "3213", "6510", "1220", "7063", "6265"],
}


def number(page, selector):
    return float(page.locator(selector).inner_text().replace("+", ""))


def assert_summary(page, courses, sp9, sp11, projected, above, below, status):
    assert number(page, "#course-credit-total") == courses
    assert number(page, "#sp9-credit-total") == sp9
    assert number(page, "#sp11-credit-total") == sp11
    assert number(page, "#credit-equation-total") == projected
    assert number(page, "#credit-total") == projected
    assert number(page, "#credit-minimum") == 27.25
    assert number(page, "#credit-additional") == above
    assert number(page, "#credit-remaining") == below
    assert page.locator(".credit-overview").get_attribute("data-credit-status") == status


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=CHROMIUM, headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 1100})
        errors = []
        page.on("console", lambda message: errors.append(f"console {message.type}: {message.text}") if message.type == "error" else None)
        page.on("pageerror", lambda error: errors.append(f"pageerror: {error}"))
        page.goto(BASE + "comprehensive-plan.html", wait_until="networkidle")
        page.evaluate("localStorage.clear()")
        page.reload(wait_until="networkidle")
        page.wait_for_function("window.PlannerApp && window.PlannerApp.state.planner")

        # The screenshot's Academic Algebra 1A pathway starts from Academic Math 8.
        page.locator("#starting-math").select_option("2825")
        for grade, codes in SUPPLIED_PLAN.items():
            for code in codes:
                added = page.evaluate("([code, grade]) => window.PlannerApp.autoAdd(code, grade)", [code, grade])
                assert added, f"Could not place supplied Grade {grade} course {code}"

        assert len(page.evaluate("window.PlannerApp.state.planner.snapshot().plan.placements")) == 32
        page.evaluate("window.PlannerApp.renderAll()")

        # Under minimum with neither Success Plan component checked.
        assert_summary(page, 27.00, 0.00, 0.00, 27.00, 0.00, 0.25, "under")
        assert "0.25 credits remain" in page.locator("#credit-caption").inner_text()

        # Exactly at minimum after SP9.
        page.locator("#sp9").check()
        assert_summary(page, 27.00, 0.25, 0.00, 27.25, 0.00, 0.00, "exact")
        assert "minimum exactly" in page.locator("#credit-caption").inner_text()

        # Supplied over-minimum example after SP11.
        page.locator("#sp11").check()
        assert_summary(page, 27.00, 0.25, 0.25, 27.50, 0.25, 0.00, "over")
        assert "0.25 credits above" in page.locator("#credit-caption").inner_text()

        # Save the complete plan, remove a 0.50-credit course, then add it back.
        page.evaluate("window.PlannerApp.saveNamedPlan('Supplied 27.50 plan')")
        saved = json.loads(page.evaluate("localStorage.getItem('cbwest-comprehensive-planner-saved-v1')"))
        saved_id = saved[0]["id"]
        record = page.evaluate("window.PlannerApp.state.planner.snapshot().plan.placements.find(row => row.courseCode === '6265')")
        page.evaluate("id => { window.PlannerApp.state.planner.removeCourse(id); window.PlannerApp.renderAll(); }", record["id"])
        assert_summary(page, 26.50, 0.25, 0.25, 27.00, 0.00, 0.25, "under")
        assert page.evaluate("window.PlannerApp.autoAdd('6265', 12)")
        page.evaluate("window.PlannerApp.renderAll()")
        assert_summary(page, 27.00, 0.25, 0.25, 27.50, 0.25, 0.00, "over")

        # Change checkbox state and schedule, then restore the named snapshot.
        page.locator("#sp11").uncheck()
        record = page.evaluate("window.PlannerApp.state.planner.snapshot().plan.placements.find(row => row.courseCode === '6265')")
        page.evaluate("id => { window.PlannerApp.state.planner.removeCourse(id); window.PlannerApp.renderAll(); }", record["id"])
        assert_summary(page, 26.50, 0.25, 0.00, 26.75, 0.00, 0.50, "under")
        page.evaluate("id => window.PlannerApp.loadNamedPlan(id)", saved_id)
        assert page.locator("#sp9").is_checked() and page.locator("#sp11").is_checked()
        assert_summary(page, 27.00, 0.25, 0.25, 27.50, 0.25, 0.00, "over")

        # PDF must repeat the same exact equation and thresholds.
        page.evaluate("window.PlannerApp.buildPdfSheet()")
        pdf_equation = " ".join(page.locator(".pdf-credit-equation").inner_text().split())
        assert "27.00 scheduled courses" in pdf_equation
        assert "0.25 SP9" in pdf_equation
        assert "0.25 SP11" in pdf_equation
        assert "27.50 projected" in pdf_equation
        pdf_stats = " ".join(page.locator(".pdf-cover-stats").inner_text().split())
        assert "27.50" in pdf_stats and "projected credits" in pdf_stats
        assert "27.25" in pdf_stats and "graduation minimum" in pdf_stats
        assert "+0.25" in pdf_stats and "additional credits" in pdf_stats

        assert not errors, "\n".join(errors)
        browser.close()
    print("Supplied 27.00 + 0.25 + 0.25 credit-summary regression passed.")


if __name__ == "__main__":
    main()
