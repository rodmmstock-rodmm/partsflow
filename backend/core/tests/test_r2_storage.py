import os
import unittest
from unittest.mock import patch

from core import r2_storage


class R2StorageTests(unittest.TestCase):
    ENV = {
        "R2_ACCOUNT_ID": "0123456789abcdef0123456789abcdef",
        "R2_ACCESS_KEY_ID": "test-access-key",
        "R2_SECRET_ACCESS_KEY": "test-secret-key",
        "R2_BUCKET": "partsflow-image-backup",
    }

    def test_missing_credentials_disable_provider(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertFalse(r2_storage.is_configured())

    def test_presigned_url_is_private_and_short_lived(self):
        with patch.dict(os.environ, self.ENV, clear=True):
            url = r2_storage.presigned_get_url("drive-source/0123456789abcdefabcd/photo.jpg")
        self.assertTrue(url.startswith(
            "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/"
            "partsflow-image-backup/drive-source/"
        ))
        self.assertIn("X-Amz-Algorithm=AWS4-HMAC-SHA256", url)
        self.assertIn("X-Amz-Expires=3600", url)
        self.assertIn("X-Amz-Signature=", url)
        self.assertNotIn("test-secret-key", url)

    def test_rejects_invalid_object_paths(self):
        with patch.dict(os.environ, self.ENV, clear=True):
            for path in ("", "../secret.jpg", "folder//photo.jpg"):
                with self.subTest(path=path):
                    with self.assertRaises(r2_storage.R2StorageConfigError):
                        r2_storage.presigned_get_url(path)

    def test_upload_uses_conditional_write_when_upsert_is_false(self):
        class Response:
            status_code = 200
            headers = {"ETag": '"test-etag"'}
            text = ""

        with patch.dict(os.environ, self.ENV, clear=True), patch.object(
            r2_storage, "_signed_request", return_value=Response()
        ) as request:
            result = r2_storage.upload_object("folder/photo.jpg", b"image", content_type="image/jpeg")
        self.assertEqual(result["status"], 200)
        self.assertEqual(request.call_args.kwargs["if_none_match"], "*")

    def test_existing_object_is_idempotent_for_non_upsert_upload(self):
        class Response:
            status_code = 412
            headers = {}
            text = ""

        with patch.dict(os.environ, self.ENV, clear=True), patch.object(
            r2_storage, "_signed_request", return_value=Response()
        ):
            result = r2_storage.upload_object("folder/photo.jpg", b"image")
        self.assertTrue(result["already_exists"])


if __name__ == "__main__":
    unittest.main()
