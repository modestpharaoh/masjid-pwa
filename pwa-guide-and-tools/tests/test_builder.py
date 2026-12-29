#!/usr/bin/env python3
"""Unit tests for Masjid PWA & Android Builder (pwa-builder.py & android_assets.py)."""

import importlib.util
import json
import os
import shutil
import sys
import tarfile
import tempfile
import unittest

TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
BUILDER_DIR = os.path.normpath(os.path.join(TESTS_DIR, ".."))
REPO_ROOT = os.path.normpath(os.path.join(BUILDER_DIR, ".."))

if BUILDER_DIR not in sys.path:
    sys.path.insert(0, BUILDER_DIR)

import android_assets  # noqa: E402


def _load_pwa_builder():
    spec = importlib.util.spec_from_file_location(
        "pwa_builder", os.path.join(BUILDER_DIR, "pwa-builder.py")
    )
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


pwa_builder = _load_pwa_builder()


class TestAndroidAssets(unittest.TestCase):
    def test_parse_and_normalize_hex_color(self):
        self.assertEqual(android_assets.parse_hex_color("#fff"), (255, 255, 255, 255))
        self.assertEqual(android_assets.parse_hex_color("#10b981"), (16, 185, 129, 255))
        self.assertEqual(android_assets.normalize_hex_color("#0F8", "#000000"), "#00ff88")
        self.assertEqual(android_assets.normalize_hex_color("not-a-color", "#123456"), "#123456")

    def test_compute_version_code(self):
        self.assertEqual(android_assets.compute_version_code("11.30.0"), 113000)
        self.assertEqual(android_assets.compute_version_code("11.30.5"), 113005)
        self.assertEqual(android_assets.compute_version_code("11.30.0", "250000"), 250000)
        self.assertEqual(android_assets.compute_version_code("invalid"), 1)

    def test_validate_app_id(self):
        self.assertEqual(android_assets.validate_app_id(""), "org.masjid.app")
        self.assertEqual(android_assets.validate_app_id("com.example.masjid"), "com.example.masjid")
        with self.assertRaises(ValueError):
            android_assets.validate_app_id("invalid_single_segment")
        with self.assertRaises(ValueError):
            android_assets.validate_app_id("com.bad-dash.app")

    def test_generate_all_56_pngs_and_overlay_xml(self):
        from PIL import Image

        logo_path = os.path.join(REPO_ROOT, "masjid-web-app", "assets", "icons", "icon_x512.png")
        self.assertTrue(os.path.isfile(logo_path), "Neutral logo icon_x512.png must exist")

        with tempfile.TemporaryDirectory() as tmpdir:
            res_dir = os.path.join(tmpdir, "res")
            count = android_assets.generate_all_png_assets(
                res_dir=res_dir,
                logo_path=logo_path,
                icon_bg_color="#ffffff",
                splash_bg_light="#ecfdf5",
                splash_bg_dark="#08100c",
            )
            self.assertEqual(count, 56)

            # Spot-check exact dimensions across all 4 asset families
            with Image.open(os.path.join(res_dir, "mipmap-xxxhdpi", "ic_launcher.png")) as im:
                self.assertEqual(im.size, (192, 192))
            with Image.open(os.path.join(res_dir, "mipmap-xxxhdpi", "ic_launcher_foreground.png")) as im:
                self.assertEqual(im.size, (432, 432))
            with Image.open(os.path.join(res_dir, "drawable-port-xhdpi", "splash.png")) as im:
                self.assertEqual(im.size, (720, 1280))
            with Image.open(os.path.join(res_dir, "drawable", "ic_banner.png")) as im:
                self.assertEqual(im.size, (320, 180))
            with Image.open(os.path.join(res_dir, "drawable-xxxhdpi", "ic_stat_masjid.png")) as im:
                self.assertEqual(im.size, (96, 96))
                self.assertEqual(im.mode, "RGBA")
                # Non-transparent pixels in Android notification icons must be pure white
                non_empty = [px for px in im.getdata() if px[3] > 0]
                self.assertTrue(len(non_empty) > 0, "Notification silhouette must not be empty")
                self.assertTrue(all(r == 255 and g == 255 and b == 255 for r, g, b, _ in non_empty))

            # Verify strings.xml & masjid-build.properties generation
            params = {
                "masjidName": "Al-Noor's Masjid",
                "androidAppId": "org.alnoor.app",
                "androidAppName": "Al-Noor App",
                "androidWidgetLabel": "Al-Noor",
                "androidTtsMasjidName": "Al-Noor Centre",
                "appVersion": "11.30.2",
            }
            strings_path = android_assets.write_overlay_strings_xml(res_dir, params)
            with open(strings_path, "r", encoding="utf-8") as f:
                xml_text = f.read()
            self.assertIn("Al-Noor App", xml_text)
            self.assertIn("org.alnoor.app", xml_text)
            self.assertIn("Al-Noor Centre", xml_text)

            props_path = android_assets.write_masjid_build_properties(tmpdir, params)
            with open(props_path, "r", encoding="utf-8") as f:
                props_text = f.read()
            self.assertIn("applicationId=org.alnoor.app", props_text)
            self.assertIn("versionCode=113002", props_text)
            self.assertIn("versionName=11.30.2", props_text)


class TestPwaBuilder(unittest.TestCase):
    def test_sanitize_profile_name_blocks_traversal(self):
        self.assertEqual(pwa_builder.sanitize_profile_name("example"), "example")
        self.assertEqual(pwa_builder.sanitize_profile_name("my-masjid_01"), "my-masjid_01")
        self.assertIsNone(pwa_builder.sanitize_profile_name(".."))
        self.assertIsNone(pwa_builder.sanitize_profile_name("../etc"))
        self.assertIsNone(pwa_builder.sanitize_profile_name("foo/bar"))
        self.assertIsNone(pwa_builder.sanitize_profile_name(""))

    def test_parse_semver(self):
        parsed = pwa_builder.parse_semver("11.30.0")
        self.assertEqual(parsed["major"], 11)
        self.assertEqual(parsed["minor"], 30)
        self.assertEqual(parsed["patch"], 0)
        self.assertEqual(parsed["base"], "11.30")
        self.assertIsNone(pwa_builder.parse_semver("not-semver"))

    def test_update_index_html_escapes_xss(self):
        html = '<title>Old</title><meta name="description" content="old">'
        out = pwa_builder.update_index_html(
            html,
            {
                "masjidName": '<script>alert(1)</script>',
                "masjidFullTitle": 'Test "Masjid"',
                "masjidDescription": 'Desc "quoted" <tag>',
            },
        )
        self.assertNotIn("<script>", out)
        self.assertIn("&lt;script&gt;", out)
        self.assertIn("&quot;quoted&quot;", out)

    def test_example_profile_exists_and_builds_pwa_cleanly(self):
        profiles = pwa_builder.list_profiles()
        self.assertIn("example", profiles)
        meta = pwa_builder.get_profile_meta("example")
        self.assertEqual(meta["androidAppId"], "org.masjid.app")

        state = pwa_builder.load_state("example")
        with tempfile.TemporaryDirectory() as tmpdir:
            orig_build_root = pwa_builder.BUILD_ROOT
            orig_build_dir = pwa_builder.BUILD_DIR
            orig_script_dir = pwa_builder.SCRIPT_DIR
            try:
                pwa_builder.BUILD_ROOT = os.path.join(tmpdir, "workspace")
                pwa_builder.BUILD_DIR = os.path.join(pwa_builder.BUILD_ROOT, "masjid-pwa")
                pwa_builder.SCRIPT_DIR = tmpdir
                result = pwa_builder.generate_pwa(dict(state), profile_name="example")
                self.assertTrue(os.path.isdir(result["build_dir"]))
                self.assertTrue(os.path.isfile(result["archive_path"]))
                with tarfile.open(result["archive_path"], "r:gz") as tar:
                    names = tar.getnames()
                    self.assertIn("masjid-pwa/index.html", names)
                    self.assertIn("masjid-pwa/assets/data/app-config.json", names)
                    self.assertIn("masjid-pwa/version.js", names)
                with open(
                    os.path.join(result["build_dir"], "assets", "data", "app-config.json"),
                    "r",
                    encoding="utf-8",
                ) as f:
                    cfg = json.load(f)
                self.assertEqual(cfg["masjidName"], state["masjidName"])
            finally:
                pwa_builder.BUILD_ROOT = orig_build_root
                pwa_builder.BUILD_DIR = orig_build_dir
                pwa_builder.SCRIPT_DIR = orig_script_dir


if __name__ == "__main__":
    unittest.main()
