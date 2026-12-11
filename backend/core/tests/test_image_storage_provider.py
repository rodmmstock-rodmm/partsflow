import os
import unittest
from unittest.mock import patch

from core import supabase_storage


class ImageStorageProviderTests(unittest.TestCase):
    R2_ENV = {
        "PARTSFLOW_IMAGE_STORAGE_PROVIDER": "r2",
        "R2_WORKER_URL": "https://partsflow-r2-gateway-preview.rodmmstock.workers.dev",
        "R2_GATEWAY_SECRET": "test-gateway-secret",
        "R2_PRESIGNED_URL_TTL_SECONDS": "3600",
    }

    def test_r2_is_enabled_without_supabase_configuration(self):
        with patch.dict(os.environ, self.R2_ENV, clear=True):
            self.assertTrue(supabase_storage.storage_enabled())

    def test_r2_image_url_uses_short_lived_private_url(self):
        with patch.dict(os.environ, self.R2_ENV, clear=True), patch(
            "core.r2_storage.presigned_get_url",
            return_value="https://private-r2.example/objects/drive-source/hash/photo.jpg?expires=1&sig=test",
        ) as signer:
            url = supabase_storage.public_image_url(
                "DATA1_Images/Stock/part-photo.jpg"
            )
        self.assertEqual(
            url,
            "https://private-r2.example/objects/drive-source/hash/photo.jpg?expires=1&sig=test",
        )
        signer.assert_called_once()

    def test_r2_record_url_stays_on_r2_when_global_default_is_supabase(self):
        env = dict(self.R2_ENV, PARTSFLOW_IMAGE_STORAGE_PROVIDER="supabase",
                   SUPABASE_URL="https://supabase.example")
        with patch.dict(os.environ, env, clear=True), patch(
            "core.r2_storage.presigned_get_url",
            return_value="https://private-r2.example/signed",
        ) as signer:
            url = supabase_storage.public_image_url(
                "DATA1_Images/Stock/r2-photo.jpg",
                provider="r2",
            )
        self.assertEqual(url, "https://private-r2.example/signed")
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


    def test_existing_supabase_image_stays_on_supabase_when_global_default_is_r2(self):
        env = dict(self.R2_ENV, SUPABASE_URL="https://supabase.example")
        with patch.dict(os.environ, env, clear=True):
            url = supabase_storage.public_image_url(
                "DATA1_Images/Stock/part-photo.jpg",
                provider="supabase",
            )
        self.assertTrue(url.startswith("https://supabase.example/storage/v1/object/public/parts-images/"))
        self.assertNotIn("private-r2.example", url)

    def test_upload_can_target_record_provider_independently_of_global_default(self):
        env = dict(self.R2_ENV, SUPABASE_URL="https://supabase.example",
                   SUPABASE_SECRET_KEY="test-secret")
        with patch.dict(os.environ, env, clear=True), patch(
            "core.supabase_storage.requests.post",
        ) as post, patch("core.r2_storage.upload_object") as r2_upload:
            post.return_value.status_code = 201
            post.return_value.json.return_value = {"Key": "uploaded"}
            result = supabase_storage.upload_object(
                "drive-source/0123456789abcdefabcd/photo.jpg",
                b"image-bytes",
                content_type="image/jpeg",
                upsert=False,
                provider="supabase",
            )
        self.assertEqual(result, {"Key": "uploaded"})
        post.assert_called_once()
        r2_upload.assert_not_called()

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
