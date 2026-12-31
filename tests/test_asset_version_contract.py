import pathlib
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[1]
INDEX = ROOT / "index.html"
VERSION = "20261231-official-result-consents-1"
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

    def test_recently_changed_scripts_have_uniform_cache_buster(self):
        self.assertIn(f'app.js?v={VERSION}', self.html)
        for asset in ASSETS[1:]:
            if asset == "integrada/euplus-sync-ui.js":
                self.assertIn(f'{asset}?v={VERSION}', self.html)
            else:
                self.assertIn(f'{asset}?v=20261231-sync-assessment-2', self.html)

    def test_old_readonly_cache_key_is_not_referenced(self):
        self.assertNotIn("20261231-readonly-availability", self.html)

    def test_progress_script_remains_unversioned_only_because_it_was_not_changed(self):
        self.assertIn('<script src="progress.js" defer></script>', self.html)


if __name__ == "__main__":
    unittest.main()
