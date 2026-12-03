"""Generate a representative planner PDF for visual regression review."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

URL = os.environ.get("PLANNER_URL", "http://127.0.0.1:4173/comprehensive-plan.html")
CHROMIUM = os.environ.get("CHROMIUM_PATH", "/opt/pw-browsers/chromium-1228/chrome-linux64/chrome")
OUT = Path(__file__).resolve().parent / "four-year-plan-export-sample.pdf"

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=CHROMIUM, headless=True)
    page = browser.new_page(viewport={"width": 1440, "height": 1000})
    page.goto(URL, wait_until="networkidle")
    page.wait_for_function("window.PlannerApp && window.PlannerApp.state.planner")
    page.evaluate("localStorage.clear()")
    page.reload(wait_until="networkidle")
    page.wait_for_function("window.PlannerApp && window.PlannerApp.state.planner")
    page.locator("#load-starter").click()
    page.wait_for_timeout(1200)
    page.evaluate("window.PlannerApp.state.profile.planName = 'College planning draft'; window.PlannerApp.buildPdfSheet()")
    page.emulate_media(media="print")
    page.pdf(path=str(OUT), format="Letter", print_background=True, prefer_css_page_size=True)
    browser.close()
print(OUT)
