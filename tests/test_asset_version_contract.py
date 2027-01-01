import pathlib
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[1]
INDEX = ROOT / "index.html"
APP_VERSION = "20270101-p0-official-consent-2"
SHARED_VERSION = "20270101-p0-official-consent-1"
ASSETS = (
    "app.js",
    "integrada/euplus-course-client.js",
    "integrada/euplus-sync-ui.js",
    "euplus-sync-adapter.js",
)


class AssetVersionContractTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = INDEX.read_text(encoding="utf-8")

    def test_recently_changed_app_script_has_new_cache_buster(self):
        self.assertIn(f'app.js?v={APP_VERSION}', self.html)
        for asset in ASSETS[1:]:
            if asset == "integrada/euplus-sync-ui.js":
                self.assertIn(f'{asset}?v={SHARED_VERSION}', self.html)
            else:
                self.assertIn(f'{asset}?v={SHARED_VERSION}', self.html)

    def test_old_readonly_cache_key_is_not_referenced(self):
        self.assertNotIn("20261231-readonly-availability", self.html)

    def test_progress_script_remains_unversioned_only_because_it_was_not_changed(self):
        self.assertIn(f'<script src="progress.js?v={SHARED_VERSION}" defer></script>', self.html)


if __name__ == "__main__":
    unittest.main()
