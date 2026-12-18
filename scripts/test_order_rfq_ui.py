"""Desktop and mobile browser smoke tests for the Order RFQ Gmail compose flow."""
import json
import re
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import sync_playwright

BASE_URL = "http://127.0.0.1:4173"
EMPLOYEE_CODE = "UI-TEST-001"
ORDER_PART_NAMES = ["RFQ E2E Bearing", "RFQ E2E Seal"]
ORDER_NUMBER_PATTERN = re.compile(r"\bR-\d{6}-\d{6}(?:-\d{2})?\b")


def login(page):
    page.goto(f"{BASE_URL}/login", wait_until="networkidle")
    page.get_by_label("รหัสเข้าสู่ระบบ").fill(EMPLOYEE_CODE)
    page.get_by_role("button", name="Login").click()
    page.wait_for_function(
        "() => !!sessionStorage.getItem('partsflow_auth_token') || "
        "!!localStorage.getItem('partsflow_auth_token')",
        timeout=10000,
    )


def mock_rfq_compose_api(page):
    captured = {}
    html = (
        '<table border="1" cellpadding="0" cellspacing="0"><tbody><tr>'
        '<td style="border:1px solid #333333;padding:6px 8px">SKU-1</td>'
        '<td style="border:1px solid #333333;padding:6px 8px">RFQ E2E Bearing</td>'
        '</tr></tbody></table>'
    )

    def handler(route):
        captured["payload"] = route.request.post_data_json
        route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps({
                "vendor": "RFQ E2E Vendor",
                "groups": [{
                    "group_key": "MC-RFQ-E2E|R|",
                    "subject": "RFQ E2E Vendor E2E saved RFQ subject phrase Machine E2E (R) Requester E2E Existing Order Remark",
                    "to": "rfq-primary@example.com",
                    "cc": ["rfq-cc@example.com"],
                    "order_numbers": ["PO-E2E-001"],
                    "message": "Please quote the following items.",
                    "table_html": html,
                    "table_text": "SKU-1 | RFQ E2E Bearing",
                }],
            }),
        )

    page.route("**/api/orders/rfq-compose/", handler)
    return captured


def assert_gmail_compose(page, captured):
    page.evaluate("""() => {
        Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            value: {
                write: async (items) => {
                    const html = await items[0].getType("text/html");
                    window.__rfqClipboardHtml = await html.text();
                    const plain = await items[0].getType("text/plain");
                    window.__rfqClipboardText = await plain.text();
                },
            },
        });
    }""")

    page.get_by_role("button", name="เตรียมอีเมลขอราคา").click()
    copy_button = page.get_by_role("button", name="คัดลอกข้อความและตาราง เปิด Gmail")
    copy_button.wait_for(timeout=10000)

    with page.expect_popup() as popup_info:
        copy_button.click()
    popup = popup_info.value
    popup.wait_for_url(re.compile(r"https://(mail\.google\.com|accounts\.google\.com)/.*"), timeout=15000)
    parsed = urlparse(popup.url)
    if parsed.hostname == "accounts.google.com":
        continuation = parse_qs(parsed.query).get("continue", [None])[0]
        assert continuation, f"Google sign-in URL has no Gmail continuation: {popup.url}"
        parsed = urlparse(continuation)
        assert parsed.hostname == "mail.google.com", f"Unexpected Google continuation: {continuation}"
    else:
        assert parsed.hostname == "mail.google.com"
    params = parse_qs(parsed.query)
    assert params.get("view") == ["cm"]
    assert params.get("to") == ["rfq-primary@example.com"]
    assert params.get("cc") == ["rfq-cc@example.com"]
    assert "RFQ E2E Vendor" in params.get("su", [""])[0]
    assert "Machine E2E" in params.get("su", [""])[0]
    assert params.get("su", [""])[0].endswith("Existing Order Remark")
    assert "-" not in params.get("su", [""])[0]
    assert "body" not in params, "Gmail compose body must remain empty so Gmail can insert its configured signature"

    html_value = page.evaluate("window.__rfqClipboardHtml")
    assert "<table" in html_value and "<td" in html_value
    assert 'border="1"' in html_value
    assert "border:1px solid" in html_value
    assert "RFQ E2E Bearing" in html_value
    assert "<th" not in html_value
    assert "Order No." not in html_value
    clipboard_text = page.evaluate("window.__rfqClipboardText")
    assert "Please quote the following items." in clipboard_text
    assert "RFQ E2E Bearing" in clipboard_text
    assert "Order No." not in clipboard_text
    assert not ORDER_NUMBER_PATTERN.search(clipboard_text), "Order number unexpectedly appears in RFQ email body"
    payload = captured.get("payload") or {}
    assert len(payload.get("order_ids") or []) == 2, payload
    assert payload.get("vendor_id"), payload
    assert payload.get("subject_topic") == "RFQ", payload
    assert "remark" not in payload, payload
    popup.close()


def select_orders_and_vendor(page, mobile=False):
    with page.expect_response(
        lambda response: "/api/orders/?" in response.url and response.request.method == "GET",
        timeout=15000,
    ) as orders_response:
        page.goto(f"{BASE_URL}/orders", wait_until="networkidle")
    response = orders_response.value
    assert response.status == 200, (
        f"Orders API failed: {response.status} {response.url} {response.text()}"
    )
    order_payload = response.json()
    visible_part_names = {
        str(item.get("part_name") or "") for item in order_payload.get("results", [])
    }
    missing_part_names = sorted(set(ORDER_PART_NAMES) - visible_part_names)
    assert not missing_part_names, (
        "RFQ E2E seed orders are missing from the selected Orders date range. "
        f"Missing={missing_part_names}; API URL={response.url}; "
        f"date_from/date_to={parse_qs(urlparse(response.url).query)}; "
        f"returned_count={order_payload.get('count')}; "
        f"sample={[{k: item.get(k) for k in ('part_name', 'date', 'status', 'lifecycle_status')} for item in order_payload.get('results', [])[:10]]}"
    )
    for part_name in ORDER_PART_NAMES:
        if mobile:
            card = page.locator(".m-order-card").filter(has_text=part_name)
            card.wait_for()
            card.locator('input[type="checkbox"]').check()
        else:
            row = page.locator("tbody tr").filter(has_text=part_name)
            try:
                row.wait_for(timeout=10000)
            except Exception as exc:
                raise AssertionError(
                    f"Order row not rendered for {part_name}. "
                    f"URL={page.url}; table_rows={page.locator('tbody tr').count()}; "
                    f"table_text={page.locator('table').all_text_contents()}; "
                    f"body_text={page.locator('body').inner_text()[:5000]}; "
                    f"API_parts={sorted(visible_part_names)}"
                ) from exc
            row.locator("input[type=checkbox]").first.check()

    page.get_by_label("ส่ง Email").select_option("RFQ")
    dialog = page.locator(".modal-card").filter(has_text="สร้างอีเมลขอราคา · 2 Order")
    vendor_input = dialog.get_by_placeholder("ค้นหาชื่อ Vendor")
    vendor_input.fill("RFQ E2E Vendor")
    dialog.get_by_role("option", name="RFQ E2E Vendor").click()


def test_vendor_rfq_message_settings(page):
    page.goto(f"{BASE_URL}/vendors", wait_until="networkidle")
    row = page.locator("tbody tr").filter(has_text="RFQ E2E Vendor")
    row.wait_for(timeout=10000)
    row.get_by_role("button", name="แก้ไข").click()

    dialog = page.locator(".modal-card")
    message = dialog.get_by_label("RFQ Message ของบัญชีนี้")
    message.wait_for(timeout=10000)
    message.fill("Reusable message saved from the Vendor page.")
    with page.expect_response(
        lambda response: "/rfq-message/" in response.url and response.request.method == "PATCH",
        timeout=10000,
    ) as save_response:
        dialog.get_by_role("button", name="บันทึก").click()
    saved_response = save_response.value
    assert saved_response.status == 200, (
        f"Vendor RFQ message save failed: {saved_response.status} {saved_response.text()}"
    )
    assert saved_response.json()["rfq_message"] == "Reusable message saved from the Vendor page."
    dialog.wait_for(state="hidden", timeout=10000)

    row = page.locator("tbody tr").filter(has_text="RFQ E2E Vendor")
    with page.expect_response(
        lambda response: "/rfq-message/" in response.url and response.request.method == "GET",
        timeout=10000,
    ) as load_response:
        row.get_by_role("button", name="แก้ไข").click()
    loaded_response = load_response.value
    assert loaded_response.status == 200
    assert loaded_response.json()["rfq_message"] == "Reusable message saved from the Vendor page."
    dialog = page.locator(".modal-card")
    message = dialog.get_by_label("RFQ Message ของบัญชีนี้")
    message.wait_for(timeout=10000)
    assert message.input_value() == "Reusable message saved from the Vendor page."
    dialog.get_by_role("button", name="ยกเลิก").click()
    dialog.wait_for(state="hidden", timeout=10000)


def test_po_balance_subject_settings(page):
    page.goto(f"{BASE_URL}/po-balance", wait_until="networkidle")
    page.get_by_role("button", name="ตั้งค่า Subject").click()
    settings = page.locator(".modal-card.subject-settings-modal")
    phrase_input = settings.get_by_label("ประโยค Subject ขอราคา")
    page.wait_for_function(
        "(selector) => !document.querySelector(selector).disabled",
        arg="[aria-label='ประโยค Subject ขอราคา']",
    )
    phrase_input.fill("E2E saved RFQ subject phrase")
    with page.expect_response(
        lambda response: "/rfq-subject-settings/" in response.url and response.request.method == "PATCH",
        timeout=10000,
    ) as save_response:
        settings.get_by_role("button", name="บันทึก Subject").first.click()
    assert save_response.value.status == 200, save_response.value.text()
    settings.get_by_role("button", name="ปิด").click()
    settings.wait_for(state="hidden", timeout=10000)

    page.reload(wait_until="networkidle")
    page.get_by_role("button", name="ตั้งค่า Subject").click()
    settings = page.locator(".modal-card.subject-settings-modal")
    phrase_input = settings.get_by_label("ประโยค Subject ขอราคา")
    page.wait_for_function(
        "(selector) => !document.querySelector(selector).disabled",
        arg="[aria-label='ประโยค Subject ขอราคา']",
    )
    assert phrase_input.input_value() == "E2E saved RFQ subject phrase"


def test_desktop_order_rfq_gmail_compose(browser):
    page = browser.new_page(viewport={"width": 1440, "height": 1000})
    login(page)
    test_vendor_rfq_message_settings(page)
    test_po_balance_subject_settings(page)
    captured = mock_rfq_compose_api(page)
    select_orders_and_vendor(page)
    assert_gmail_compose(page, captured)
    page.close()


def test_mobile_po_search_across_months(browser):
    page = browser.new_page(
        viewport={"width": 390, "height": 844},
        is_mobile=True,
        has_touch=True,
    )
    login(page)
    page.goto(f"{BASE_URL}/orders", wait_until="networkidle")

    search = page.locator(".m-po-search")
    search.wait_for(timeout=10000)
    selected_year = page.locator(".m-month-nav-v9 > div").first.locator("b").inner_text().strip()
    assert re.fullmatch(r"\d{4}", selected_year), f"Could not read selected year: {selected_year!r}"
    search.get_by_label("ค้นหา PO ทุกเดือน").fill("PO-MOBILE-E2E-")

    def run_search():
        search.get_by_label("ค้นหา PO ทุกเดือน").fill("PO-MOBILE-E2E-")
        with page.expect_response(
            lambda response: "/api/orders/?" in response.url and "po_search=1" in response.url,
            timeout=15000,
        ) as search_response:
            search.get_by_role("button", name="ค้นหา PO").click()
        response = search_response.value
        assert response.status == 200, f"Mobile PO search failed: {response.status} {response.text()}"
        results = page.locator(".m-po-results > button")
        results.first.wait_for(timeout=10000)
        assert results.count() == 2, f"Expected two month results, got {results.count()}: URL={response.url}; payload={response.json()}; UI={page.locator('.m-po-results').inner_text()}"
        return results

    results = run_search()
    february = results.filter(has_text="ก.พ.")
    assert february.count() == 1, page.locator(".m-po-results").inner_text()
    with page.expect_response(
        lambda response: "/api/orders/?" in response.url and "po_search=1" not in response.url,
        timeout=15000,
    ) as feb_response:
        february.click()
    assert feb_response.value.status == 200, feb_response.value.text()
    assert f"date_from={selected_year}-02-01" in feb_response.value.url, feb_response.value.url
    page.locator(".m-order-card").filter(has_text="PO Search E2E February").wait_for(timeout=10000)

    results = run_search()
    january = results.filter(has_text="ม.ค.")
    assert january.count() == 1, page.locator(".m-po-results").inner_text()
    with page.expect_response(
        lambda response: "/api/orders/?" in response.url and "po_search=1" not in response.url,
        timeout=15000,
    ) as jan_response:
        january.click()
    assert jan_response.value.status == 200, jan_response.value.text()
    assert f"date_from={selected_year}-01-01" in jan_response.value.url, jan_response.value.url
    page.locator(".m-order-card").filter(has_text="PO Search E2E January").wait_for(timeout=10000)
    page.close()


def test_desktop_po_search_results_are_clickable(browser):
    page = browser.new_page(viewport={"width": 1440, "height": 1000})
    login(page)
    page.goto(f"{BASE_URL}/orders", wait_until="networkidle")

    search = page.locator(".order-po-search-v9")
    search.wait_for(timeout=10000)
    selected_year = page.locator(".order-month-year-v9 b").inner_text().strip()
    assert re.fullmatch(r"\\d{4}", selected_year), f"Could not read selected year: {selected_year!r}"

    search.get_by_label("ค้นหา PO ทุกเดือน").fill("PO-MOBILE-E2E-")
    with page.expect_response(
        lambda response: "/api/orders/?" in response.url and "po_search=1" in response.url,
        timeout=15000,
    ) as search_response:
        search.get_by_role("button", name="ค้นหา PO").click()
    response = search_response.value
    assert response.status == 200, f"Desktop PO search failed: {response.status} {response.text()}"

    results = page.locator(".order-po-results-v9 > button")
    results.first.wait_for(timeout=10000)
    assert results.count() == 2, (
        f"Expected two desktop month results, got {results.count()}: "
        f"{page.locator('.order-po-results-v9').inner_text()}"
    )
    february = results.filter(has_text="ก.พ.")
    assert february.count() == 1, page.locator(".order-po-results-v9").inner_text()
    with page.expect_response(
        lambda item: "/api/orders/?" in item.url and "po_search=1" not in item.url,
        timeout=15000,
    ) as month_response:
        february.click()
    loaded = month_response.value
    assert loaded.status == 200, loaded.text()
    assert f"date_from={selected_year}-02-01" in loaded.url, loaded.url
    page.locator("tbody tr").filter(has_text="PO Search E2E February").wait_for(timeout=10000)
    page.close()


def test_mobile_order_rfq_gmail_compose(browser):
    page = browser.new_page(
        viewport={"width": 390, "height": 844},
        is_mobile=True,
        has_touch=True,
    )
    login(page)
    captured = mock_rfq_compose_api(page)
    select_orders_and_vendor(page, mobile=True)
    assert_gmail_compose(page, captured)
    page.close()


def main():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        try:
            test_desktop_order_rfq_gmail_compose(browser)
            test_desktop_po_search_results_are_clickable(browser)
            test_mobile_po_search_across_months(browser)
            test_mobile_order_rfq_gmail_compose(browser)
        finally:
            browser.close()
    print("PASS: Order RFQ Gmail compose desktop and mobile browser E2E")


if __name__ == "__main__":
    main()
