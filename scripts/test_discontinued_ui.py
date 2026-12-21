"""Desktop/mobile browser smoke coverage for Discontinued Part and its history."""
from playwright.sync_api import sync_playwright

BASE_URL = "http://127.0.0.1:4173"
EMPLOYEE_CODE = "UI-DISCONTINUED-001"
PART_SKU = "E2E-DISC-001"
REPLACEMENT_SKU = "E2E-DISC-002"


def login(page):
    page.goto(f"{BASE_URL}/login", wait_until="networkidle")
    page.get_by_label("รหัสเข้าสู่ระบบ").fill(EMPLOYEE_CODE)
    page.get_by_role("button", name="Login").click()
    page.wait_for_function(
        "() => !!sessionStorage.getItem('partsflow_auth_token') || "
        "!!localStorage.getItem('partsflow_auth_token')",
        timeout=10000,
    )


def run_viewport(browser, viewport, mobile):
    page = browser.new_page(viewport=viewport, is_mobile=mobile, has_touch=mobile)
    login(page)
    page.goto(f"{BASE_URL}/discontinued-parts", wait_until="networkidle")
    page.get_by_role("heading", name="Discontinued Part").wait_for()

    row = page.locator("tbody tr").filter(has_text=PART_SKU)
    row.wait_for()
    assert row.get_by_text("E2E manufacturer confirmation").is_visible()
    assert row.get_by_text(REPLACEMENT_SKU).is_visible()

    row.get_by_role("button", name="รายละเอียด / เพิ่ม Replacement").click()
    modal = page.locator(".modal").filter(has_text=PART_SKU)
    modal.wait_for()
    assert modal.get_by_label("แหล่งข้อมูล / ผู้ผลิต / เอกสารอ้างอิง").input_value() == "E2E manufacturer notice"
    modal.get_by_text("ประวัติ Replacement").wait_for()
    modal.get_by_role("button", name=REPLACEMENT_SKU, exact=False).wait_for()

    metrics = page.evaluate(
        "() => ({documentWidth: document.documentElement.scrollWidth, viewportWidth: window.innerWidth})"
    )
    assert metrics["documentWidth"] <= metrics["viewportWidth"], metrics
    page.close()


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        run_viewport(browser, {"width": 1440, "height": 1000}, False)
        run_viewport(browser, {"width": 390, "height": 844}, True)
        browser.close()
    print("PASS: Discontinued Part list, details, replacement history, and responsive layout on desktop/mobile.")


if __name__ == "__main__":
    main()
