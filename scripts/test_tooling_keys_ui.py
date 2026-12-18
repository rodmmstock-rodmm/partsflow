"""Desktop/mobile browser coverage for Tooling Vehicle Keys on disposable SQLite."""
from playwright.sync_api import sync_playwright

BASE_URL = "http://127.0.0.1:4173"
EMPLOYEE_CODE = "UI-TEST-001"
KEY_LABEL = "E2E Test Vehicle Key"


def login(page):
    page.goto(f"{BASE_URL}/login", wait_until="networkidle")
    page.get_by_label("รหัสเข้าสู่ระบบ").fill(EMPLOYEE_CODE)
    page.get_by_role("button", name="Login").click()
    page.wait_for_function(
        "() => !!sessionStorage.getItem('partsflow_auth_token') || "
        "!!localStorage.getItem('partsflow_auth_token')",
        timeout=10000,
    )


def test_desktop_key_borrow_return_and_edit_history(browser):
    page = browser.new_page(viewport={"width": 1440, "height": 1000})
    login(page)
    page.goto(f"{BASE_URL}/tooling-keys", wait_until="networkidle")
    page.get_by_role("heading", name="ยืม-คืนกุญแจไขรถเครื่องมือ").wait_for()
    page.get_by_text(KEY_LABEL).wait_for()

    key_card = page.locator("article.panel").filter(has_text=KEY_LABEL)
    key_card.get_by_role("button", name="ยืมกุญแจ").click()
    borrower = page.get_by_label("ชื่อผู้ยืม *")
    borrower_options = borrower.locator("option").all_text_contents()
    assert borrower_options[0] == "เลือกพนักงาน"
    assert "Tooling UI Tester" in borrower_options
    assert "Tooling UI Returner" in borrower_options
    assert all("UI-TEST-" not in option for option in borrower_options)
    borrower.select_option(label="Tooling UI Tester")
    page.get_by_role("button", name="ยืนยันการยืม").click()
    page.get_by_text("บันทึกการยืมกุญแจแล้ว").wait_for()

    page.get_by_role("button", name="คืนกุญแจ").click()
    page.get_by_role("button", name="ยืนยันการคืน").click()
    page.get_by_text("บันทึกการคืนกุญแจแล้ว").wait_for()

    page.get_by_role("button", name="ประวัติการยืม-คืน").click()
    row = page.locator("tbody tr").filter(has_text="หมายเลข 7")
    row.get_by_text("Tooling UI Tester").first.wait_for()
    row.get_by_role("button", name="แก้ไข").click()

    returner = page.locator("select").last
    returner_options = returner.locator("option").all_text_contents()
    assert returner_options[0] == "เลือกพนักงานผู้คืน"
    assert "Tooling UI Tester" in returner_options
    assert "Tooling UI Returner" in returner_options
    assert all("UI-TEST-" not in option for option in returner_options)
    returner.select_option(label="Tooling UI Returner")
    page.get_by_role("button", name="บันทึกประวัติ").click()
    page.get_by_text("แก้ไขประวัติการยืม-คืนแล้ว").wait_for()
    page.locator("tbody tr").filter(has_text="หมายเลข 7").get_by_text("Tooling UI Returner").wait_for()
    page.close()


def test_mobile_key_page_and_history_are_responsive(browser):
    page = browser.new_page(
        viewport={"width": 390, "height": 844},
        is_mobile=True,
        has_touch=True,
    )
    login(page)
    page.goto(f"{BASE_URL}/tooling-keys", wait_until="networkidle")
    page.get_by_role("heading", name="ยืม-คืนกุญแจไขรถเครื่องมือ").wait_for()
    page.get_by_text(KEY_LABEL).wait_for()
    page.get_by_role("button", name="ประวัติการยืม-คืน").click()
    page.get_by_text("Tooling UI Returner").wait_for()
    dimensions = page.evaluate(
        "() => ({width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth})"
    )
    assert dimensions["scroll"] <= dimensions["width"], dimensions
    page.close()



def test_manager_photo_can_be_expanded_on_desktop_and_mobile(browser):
    for viewport, mobile in [({"width": 1440, "height": 1000}, False), ({"width": 390, "height": 844}, True)]:
        page = browser.new_page(viewport=viewport, is_mobile=mobile, has_touch=mobile)

        def add_manager_photo(route):
            response = route.fetch()
            payload = response.json()
            key = next(row for row in payload["results"] if row["label"] == KEY_LABEL)
            key["managers"] = [{
                "id": "manager-photo-e2e",
                "name": "Tooling UI Manager",
                "image_url": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Crect width='160' height='160' fill='%23dbeafe'/%3E%3C/svg%3E",
            }]
            route.fulfill(response=response, json=payload)

        page.route("**/tooling-keys/", add_manager_photo)
        login(page)
        page.goto(f"{BASE_URL}/tooling-keys", wait_until="networkidle")
        page.get_by_text(KEY_LABEL).wait_for()
        page.get_by_role("button", name="ขยายรูปผู้ดูแล Tooling UI Manager").click()

        dialog = page.locator(".modal-card").filter(
            has=page.get_by_role("heading", name="รูปผู้ดูแล Tooling UI Manager")
        )
        photo = dialog.locator("img")
        photo.wait_for()
        assert photo.get_attribute("alt") == "รูปผู้ดูแล Tooling UI Manager"
        assert photo.get_attribute("src").startswith("data:image/svg+xml,")

        dialog.get_by_role("button").click()
        assert dialog.count() == 0
        page.close()


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        try:
            test_desktop_key_borrow_return_and_edit_history(browser)
            test_mobile_key_page_and_history_are_responsive(browser)
            test_manager_photo_can_be_expanded_on_desktop_and_mobile(browser)
        finally:
            browser.close()
    print("PASS: Tooling Vehicle Keys desktop/mobile borrow/return/history and manager photo preview")


if __name__ == "__main__":
    main()
