import unittest
from pathlib import Path

ROOT = Path(__file__).parents[1]
CLIENT = (ROOT / "integrada/euplus-course-client.js").read_text(encoding="utf-8")
UI = (ROOT / "integrada/euplus-sync-ui.js").read_text(encoding="utf-8")


class V22FrontContractTests(unittest.TestCase):
    def test_register_uses_only_confirmed_v22_fields(self):
        start = CLIENT.index("function registerAccount(")
        end = CLIENT.index("function requestEmailCode", start)
        block = CLIENT[start:end]
        self.assertIn("function registerAccount(email, code, profile, saveProgressConsent, newsConsent)", block)
        self.assertIn("{ email: cleanEmail, code: cleanCode, profile: clean, saveProgressConsent: true, newsConsent: newsConsent === true }", block)
        self.assertNotIn("accessToken:", block)
        self.assertNotIn("frontId:", block)
        self.assertIn("/^\\d{6}$/", block)

    def test_ui_reuses_the_verified_code_only_for_registration(self):
        self.assertIn("verifiedCode = code", UI)
        self.assertIn("client.registerAccount(verifiedEmail, verifiedCode, profile, true", UI)
        self.assertIn("verifiedEmail = ''; verifiedCode = ''", UI)

    def test_course_progress_payload_has_no_extra_consent_field(self):
        start = CLIENT.index("function saveCourseProgress(")
        end = CLIENT.index("function getCourseProgress", start)
        block = CLIENT[start:end]
        self.assertIn("Object.assign(base, { progress: whitelistProgress(progress) })", block)
        self.assertNotIn("consent:", block)

    def test_registration_code_and_preferences_use_v22_payloads(self):
        request = CLIENT[CLIENT.index("function requestCourseAccessCode("):CLIENT.index("function verifyCourseAccessCode")]
        self.assertIn("requestCourseAccessCode: 'mfRequestRegistrationCode'", CLIENT)
        self.assertIn("{ email: clean }", request)
        self.assertNotIn("frontId", request)
        self.assertIn("mfSetConsentPreferences", CLIENT)
        self.assertIn("{ sessionToken, saveProgressConsent: true, newsConsent: consent }", CLIENT)
        self.assertIn("{ sessionToken, saveProgressConsent: true, newsConsent: false }", CLIENT)

    def test_learning_state_payload_has_no_extra_consent_and_enforces_size(self):
        start = CLIENT.index("function getLearningState(")
        end = CLIENT.index("function issueCourseCertificate", start)
        block = CLIENT[start:end]
        self.assertIn("{ sessionToken, frontId: settings.frontId }", block)
        self.assertIn("expectedRevision: expectedRevision == null ? 0 : expectedRevision, state", block)
        self.assertNotIn("expectedRevision: expectedRevision == null ? 0 : expectedRevision, state, consent", block)
        self.assertIn("serialized.length > 18000", block)


if __name__ == "__main__":
    unittest.main()
