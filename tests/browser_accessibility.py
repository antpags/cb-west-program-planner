"""Lightweight semantic and keyboard accessibility regression for every planner page."""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ.get("PLANNER_URL", "http://127.0.0.1:4173/")
CHROMIUM = os.environ.get("CHROMIUM_PATH", "/opt/pw-browsers/chromium-1228/chrome-linux64/chrome")
PAGES = ["index.html", "comprehensive-plan.html", "grade-9.html", "grade-10.html", "grade-11.html", "grade-12.html"]

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=CHROMIUM, headless=True)
    for path in PAGES:
        page = browser.new_page(viewport={"width": 1280, "height": 900})
        page.goto(BASE + path, wait_until="networkidle")
        page.wait_for_function("window.PlannerApp && window.PlannerApp.state.planner")
        audit = page.evaluate("""
        () => {
          const ids = [...document.querySelectorAll('[id]')].map(node => node.id);
          const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
          const unnamedButtons = [...document.querySelectorAll('button')].filter(node => !(node.getAttribute('aria-label') || node.textContent.trim()));
          const missingAlt = [...document.querySelectorAll('img')].filter(node => !node.hasAttribute('alt'));
          const unlabelledControls = [...document.querySelectorAll('input:not([type=hidden]), select')].filter(node => !(node.labels?.length || node.getAttribute('aria-label') || node.getAttribute('aria-labelledby')));
          return { duplicates, unnamedButtons: unnamedButtons.length, missingAlt: missingAlt.length, unlabelledControls: unlabelledControls.map(node => node.id) };
        }
        """)
        assert audit["duplicates"] == [], f"{path}: duplicate IDs {audit['duplicates']}"
        assert audit["unnamedButtons"] == 0, f"{path}: unnamed buttons"
        assert audit["missingAlt"] == 0, f"{path}: images without alt"
        assert audit["unlabelledControls"] == [], f"{path}: unlabelled controls {audit['unlabelledControls']}"
        assert page.locator("h1").count() == 1
        assert page.locator("main#top").count() == 1
        page.locator("body").press("Tab")
        assert page.locator(":focus").get_attribute("class") == "skip-link"
        page.close()
    browser.close()
print("Accessibility semantics and keyboard regression passed on all six pages.")
