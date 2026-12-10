import os
import unittest
from unittest.mock import patch

from core import supabase_storage


class ImageStorageProviderTests(unittest.TestCase):
    R2_ENV = {
        "PARTSFLOW_IMAGE_STORAGE_PROVIDER": "r2",
        "R2_ACCOUNT_ID": "0123456789abcdef0123456789abcdef",
        "R2_ACCESS_KEY_ID": "test-access-key",
        "R2_SECRET_ACCESS_KEY": "test-secret-key",
        "R2_BUCKET": "partsflow-image-backup",
    }

    def test_r2_is_enabled_without_supabase_configuration(self):
        with patch.dict(os.environ, self.R2_ENV, clear=True):
            self.assertTrue(supabase_storage.storage_enabled())

    def test_r2_image_url_uses_short_lived_private_url(self):
        with patch.dict(os.environ, self.R2_ENV, clear=True), patch(
            "core.r2_storage.presigned_get_url",
            return_value="https://private-r2.example/object?X-Amz-Signature=test",
        ) as signer:
            url = supabase_storage.public_image_url(
                "DATA1_Images/Stock/part-photo.jpg"
            )
        self.assertEqual(
            url,
            "https://private-r2.example/object?X-Amz-Signature=test",
        )
        signer.assert_called_once()

    def test_r2_upload_routes_through_private_adapter(self):
        with patch.dict(os.environ, self.R2_ENV, clear=True), patch(
            "core.r2_storage.upload_object",
            return_value={"status": 200},
        ) as upload:
            result = supabase_storage.upload_object(
                "drive-source/0123456789abcdefabcd/photo.jpg",
                b"image-bytes",
                content_type="image/jpeg",
                upsert=False,
            )
        self.assertEqual(result, {"status": 200})
        upload.assert_called_once()

    def test_unknown_provider_fails_closed(self):
        with patch.dict(
            os.environ,
            {"PARTSFLOW_IMAGE_STORAGE_PROVIDER": "unknown"},
            clear=True,
        ):
            self.assertFalse(supabase_storage.storage_enabled())
            self.assertEqual(
                supabase_storage.public_image_url(
                    "DATA1_Images/Stock/part-photo.jpg"
                ),
                "",
            )


if __name__ == "__main__":
    unittest.main()
