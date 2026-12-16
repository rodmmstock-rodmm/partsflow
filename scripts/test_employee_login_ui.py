"""End-to-end coverage for the employee profile menu and replacement login credential."""
import base64
from playwright.sync_api import sync_playwright

BASE_URL = "http://127.0.0.1:4173"


def login(page, credential):
    page.goto(f"{BASE_URL}/login", wait_until="networkidle")
    field = page.get_by_label("รหัสเข้าสู่ระบบ")
    assert field.get_attribute("type") == "password"
    field.fill(credential)
    page.get_by_role("button", name="แสดงรหัส").click()
    assert field.get_attribute("type") == "text"
    page.get_by_role("button", name="ซ่อนรหัส").click()
    assert field.get_attribute("type") == "password"
    page.get_by_role("button", name="Login").click()
    page.wait_for_function(
        "() => !!sessionStorage.getItem('partsflow_auth_token') || "
        "!!localStorage.getItem('partsflow_auth_token')",
        timeout=10000,
    )


def open_profile_menu(page):
    trigger = page.get_by_role("button", name="เปิดเมนูโปรไฟล์")
    trigger.click()
    page.get_by_role("menu").get_by_text("บัญชีของฉัน").wait_for()
    page.get_by_role("menuitem", name="เปลี่ยนรูปภาพโปรไฟล์").wait_for()
    page.get_by_role("menuitem", name="เปลี่ยนรหัสเข้าสู่ระบบ").wait_for()


def test_desktop_profile_and_credential_replacement(browser):
    page = browser.new_page(viewport={"width": 1440, "height": 960})
    login(page, "UI-TEST-001")

    # The profile trigger includes both avatar and employee identity on desktop.
    page.locator(".profile-menu-user-copy").get_by_text("Tooling UI Tester").wait_for()
    open_profile_menu(page)
    page.get_by_role("menuitem", name="เปลี่ยนรูปภาพโปรไฟล์").click()
    photo_modal = page.locator(".employee-photo-modal")
    photo_modal.get_by_role("heading", name="รูปโปรไฟล์พนักงาน").wait_for()

    # Exercise image selection, crop, and save without calling real object storage.
    upload_result = {}
    def mock_profile_upload(route):
        upload_result["called"] = True
        upload_result["content_type"] = route.request.headers.get("content-type", "")
        route.fulfill(status=200, content_type="application/json", body='{"success":true}')

    page.route("**/api/employees/*/image/", mock_profile_upload)
    photo_modal.locator('input[type="file"]').set_input_files({
        "name": "profile.png",
        "mimeType": "image/png",
        "buffer": base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/9ZcAAAAASUVORK5CYII="),
    })
    photo_modal.get_by_role("button", name="ใช้รูปภาพนี้").wait_for()
    photo_modal.get_by_role("button", name="ใช้รูปภาพนี้").click()
    photo_modal.get_by_role("button", name="บันทึกรูปภาพ").wait_for()
    photo_modal.get_by_role("button", name="บันทึกรูปภาพ").click()
    photo_modal.wait_for(state="detached", timeout=10000)
    assert upload_result.get("called"), "Profile photo upload request was not sent"
    page.unroute("**/api/employees/*/image/")

    open_profile_menu(page)
    page.get_by_role("menuitem", name="เปลี่ยนรหัสเข้าสู่ระบบ").click()
    dialog = page.locator(".profile-credential-modal")
    dialog.get_by_text("เปลี่ยนรหัสเข้าสู่ระบบ").wait_for()
    current = dialog.get_by_label("รหัสปัจจุบัน", exact=True)
    new = dialog.get_by_label("รหัสใหม่", exact=True)
    confirm = dialog.get_by_label("ยืนยันรหัสใหม่", exact=True)
    assert current.get_attribute("type") == "password"
    assert new.get_attribute("type") == "password"
    assert confirm.get_attribute("type") == "password"

    current.fill("UI-TEST-001")
    new.fill("PartsFlowE2E2026")
    confirm.fill("PartsFlowE2E2027")
    dialog.get_by_role("button", name="บันทึกรหัสใหม่").click()
    dialog.get_by_text("รหัสใหม่และการยืนยันรหัสไม่ตรงกัน").wait_for()

    confirm.fill("PartsFlowE2E2026")
    dialog.get_by_role("button", name="บันทึกรหัสใหม่").click()
    dialog.get_by_text("เปลี่ยนรหัสเข้าสู่ระบบเรียบร้อยแล้ว").wait_for()
    dialog.get_by_role("button", name="ปิด").click()

    # The old employee code must no longer authenticate after replacement.
    page.get_by_role("button", name="ออกจากระบบ").click()
    page.get_by_label("รหัสเข้าสู่ระบบ").fill("UI-TEST-001")
    page.get_by_role("button", name="Login").click()
    page.get_by_text("รหัสเข้าสู่ระบบไม่ถูกต้อง หรือบัญชีไม่ได้เปิดใช้งาน").wait_for()

    page.get_by_label("รหัสเข้าสู่ระบบ").fill("PartsFlowE2E2026")
    page.get_by_role("button", name="Login").click()
    page.wait_for_function(
        "() => !!sessionStorage.getItem('partsflow_auth_token') || "
        "!!localStorage.getItem('partsflow_auth_token')",
        timeout=10000,
    )
    page.close()


def test_mobile_profile_menu_and_dialogs(browser):
    page = browser.new_page(
        viewport={"width": 390, "height": 844},
        is_mobile=True,
        has_touch=True,
    )
    login(page, "UI-TEST-002")
    page.locator(".m-topbar-actions .profile-menu-user-copy strong").get_by_text("Tooling UI Returner").wait_for()
    open_profile_menu(page)
    page.get_by_role("menuitem", name="เปลี่ยนรูปภาพโปรไฟล์").click()
    page.locator(".employee-photo-modal").get_by_role("heading", name="รูปโปรไฟล์พนักงาน").wait_for()
    page.locator(".employee-photo-modal .modal-head button").click()

    open_profile_menu(page)
    page.get_by_role("menuitem", name="เปลี่ยนรหัสเข้าสู่ระบบ").click()
    dialog = page.locator(".profile-credential-modal")
    dialog.get_by_text("เปลี่ยนรหัสเข้าสู่ระบบ").wait_for()
    assert dialog.get_by_label("รหัสปัจจุบัน", exact=True).get_attribute("type") == "password"
    assert dialog.get_by_label("รหัสใหม่", exact=True).get_attribute("type") == "password"
    assert dialog.get_by_label("ยืนยันรหัสใหม่", exact=True).get_attribute("type") == "password"
    dialog.get_by_role("button", name="ปิด").click()
    page.close()


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        try:
            test_desktop_profile_and_credential_replacement(browser)
            test_mobile_profile_menu_and_dialogs(browser)
        finally:
            browser.close()
    print("PASS: desktop/mobile profile menu, profile-photo modal, masked credential form, and employee-code replacement")


if __name__ == "__main__":
    main()
