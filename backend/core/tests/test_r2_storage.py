import os
import unittest
from unittest.mock import Mock, patch
from urllib.parse import parse_qs, unquote, urlsplit
import hashlib
import hmac

from core import r2_storage


class R2StorageTests(unittest.TestCase):
    ENV = {
        "R2_WORKER_URL": "https://partsflow-r2-gateway-preview.rodmmstock.workers.dev",
        "R2_GATEWAY_SECRET": "test-gateway-secret",
        "R2_PRESIGNED_URL_TTL_SECONDS": "3600",
    }

    def test_missing_gateway_config_disables_provider(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertFalse(r2_storage.is_configured())

    def test_presigned_url_is_private_and_short_lived(self):
        key = "drive-source/0123456789abcdefabcd/photo.jpg"
        with patch.dict(os.environ, self.ENV, clear=True):
            url = r2_storage.presigned_get_url(key)
        parsed = urlsplit(url)
        query = parse_qs(parsed.query)
        expires = int(query["expires"][0])
        expected = hmac.new(
            self.ENV["R2_GATEWAY_SECRET"].encode(),
            f"GET\n{key}\n{expires}".encode(),
            hashlib.sha256,
        ).hexdigest()
        self.assertEqual(parsed.scheme, "https")
        self.assertEqual(
            unquote(parsed.path),
            f"/objects/{key}",
        )
        self.assertEqual(query["sig"][0], expected)
        self.assertNotIn(self.ENV["R2_GATEWAY_SECRET"], url)
        self.assertEqual(expires - __import__("time").time() // 1, 3600)

    def test_rejects_invalid_object_paths(self):
        with patch.dict(os.environ, self.ENV, clear=True):
            for path in ("", "../secret.jpg", "folder//photo.jpg", "other-bucket/photo.jpg"):
                with self.subTest(path=path):
                    with self.assertRaises(r2_storage.R2StorageConfigError):
                        r2_storage.presigned_get_url(path)

    def test_upload_uses_conditional_write_when_upsert_is_false(self):
        response = Mock(status_code=200)
        response.json.return_value = {"etag": "test-etag"}
        with patch.dict(os.environ, self.ENV, clear=True), patch(
            "core.r2_storage.requests.put", return_value=response
        ) as put:
            result = r2_storage.upload_object(
                "drive-source/0123456789abcdefabcd/photo.jpg",
                b"image",
                content_type="image/jpeg",
            )
        self.assertEqual(result["status"], 200)
        self.assertEqual(put.call_args.kwargs["headers"]["If-None-Match"], "*")

    def test_existing_object_is_idempotent_for_non_upsert_upload(self):
        response = Mock(status_code=412, text="Object already exists")
        with patch.dict(os.environ, self.ENV, clear=True), patch(
            "core.r2_storage.requests.put", return_value=response
        ):
            result = r2_storage.upload_object(
                "drive-source/0123456789abcdefabcd/photo.jpg", b"image"
            )
        self.assertTrue(result["already_exists"])

    def test_head_uses_backend_secret(self):
        response = Mock(status_code=200)
        with patch.dict(os.environ, self.ENV, clear=True), patch(
            "core.r2_storage.requests.head", return_value=response
        ) as head:
            status = r2_storage.head_object_status(
                "drive-source/0123456789abcdefabcd/photo.jpg"
            )
        self.assertEqual(status, 200)
        self.assertEqual(
            head.call_args.kwargs["headers"]["Authorization"],
            f"Bearer {self.ENV['R2_GATEWAY_SECRET']}",
        )


if __name__ == "__main__":
    unittest.main()
