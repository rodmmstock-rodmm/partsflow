"""Temporary Preview-only end-to-end test for the private R2 gateway.

This endpoint performs CRUD only on one dedicated, tiny test object. It never
reads application data and always attempts to delete the test object.
Remove this module and route after the live gateway test is complete.
"""
import os

import requests
from django.http import JsonResponse
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny

from . import r2_storage


TEST_OBJECT_KEY = "drive-source/5f7d9a2b6c1e4f8a0d3b/r2-gateway-self-test.png"
TEST_IMAGE = b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\x0bIDATx\x9cc`\x00\x02\x00\x00\x05\x00\x01\xa5\xf6\x1e\x00\x00\x00\x00IEND\xaeB`\x82'


@api_view(["GET"])
@permission_classes([AllowAny])
def r2_gateway_self_test(request):
    # Vercel sets VERCEL_ENV to "preview" for Preview deployments. Fail closed
    # everywhere else so this temporary route cannot operate in Production.
    if os.getenv("VERCEL_ENV", "").strip().lower() != "preview":
        return JsonResponse({"detail": "Not found"}, status=404)
    if not r2_storage.is_configured():
        return JsonResponse({"detail": "R2 Preview configuration is incomplete"}, status=503)

    result = {
        "environment": "preview",
        "put": False,
        "head_after_put": False,
        "signed_get": False,
        "content_match": False,
        "delete": False,
        "head_after_delete": False,
        "cleanup_attempted": False,
    }
    uploaded = False
    deleted = False

    try:
        initial_head = r2_storage.head_object_status(TEST_OBJECT_KEY)
        if initial_head != 404:
            result["preflight"] = "object_exists_or_gateway_error"
            result["preflight_status"] = initial_head
            return JsonResponse(result, status=409)

        put_result = r2_storage.upload_object(
            TEST_OBJECT_KEY,
            TEST_IMAGE,
            content_type="image/png",
            upsert=False,
        )
        result["put_status"] = put_result.get("status")
        result["put"] = put_result.get("status") in {200, 201, 204}
        uploaded = result["put"]
        if not uploaded:
            return JsonResponse(result, status=502)

        head_status = r2_storage.head_object_status(TEST_OBJECT_KEY)
        result["head_after_put_status"] = head_status
        result["head_after_put"] = head_status == 200

        get_response = requests.get(
            r2_storage.presigned_get_url(TEST_OBJECT_KEY, expires_seconds=300),
            timeout=15,
        )
        result["get_status"] = get_response.status_code
        result["signed_get"] = get_response.status_code == 200
        result["content_match"] = (
            get_response.status_code == 200
            and get_response.content == TEST_IMAGE
            and get_response.headers.get("Content-Type", "").split(";", 1)[0].lower() == "image/png"
        )

        delete_response = requests.delete(
            r2_storage._url(TEST_OBJECT_KEY),
            headers=r2_storage._auth_headers(),
            timeout=15,
        )
        result["delete_status"] = delete_response.status_code
        result["delete"] = delete_response.status_code in {200, 202, 204}
        deleted = result["delete"]

        final_head = r2_storage.head_object_status(TEST_OBJECT_KEY)
        result["head_after_delete_status"] = final_head
        result["head_after_delete"] = final_head == 404

        passed = all(
            result[key]
            for key in (
                "put",
                "head_after_put",
                "signed_get",
                "content_match",
                "delete",
                "head_after_delete",
            )
        )
        return JsonResponse(result, status=200 if passed else 502)
    except (r2_storage.R2StorageConfigError, r2_storage.R2StorageRequestError, requests.RequestException):
        result["error"] = "gateway_request_failed"
        return JsonResponse(result, status=502)
    finally:
        if uploaded and not deleted:
            result["cleanup_attempted"] = True
            try:
                cleanup = requests.delete(
                    r2_storage._url(TEST_OBJECT_KEY),
                    headers=r2_storage._auth_headers(),
                    timeout=15,
                )
                result["cleanup_status"] = cleanup.status_code
            except requests.RequestException:
                result["cleanup_status"] = "request_failed"
