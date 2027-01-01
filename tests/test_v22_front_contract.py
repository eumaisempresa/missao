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
        self.assertIn("saveProgressConsent !== true && saveProgressConsent !== false", block)
        self.assertIn("{ email: normalizedEmail, code: normalizedCode, profile: clean, saveProgressConsent, newsConsent: newsConsent === true }", block)
        self.assertNotIn("accessToken:", block)
        self.assertNotIn("frontId:", block)
        self.assertIn("/^\\d{6}$/", block)

    def test_ui_passes_both_explicit_progress_consent_choices(self):
        self.assertIn("client.registerAccount(profile.email, code, profile, registerForm.elements.saveProgress.checked, registerForm.elements.materialsOptIn.checked)", UI)
        self.assertIn("registerForm.elements.saveProgress.checked", UI)
        self.assertNotIn("verifiedCode", UI)
        self.assertNotIn("requestCourseAccessCode", UI)

    def test_registration_code_uses_confirmed_method_and_payload(self):
        self.assertIn("requestRegistrationCode: 'mfRequestRegistrationCode'", CLIENT)
        start = CLIENT.index("function requestRegistrationCode(")
        end = CLIENT.index("function registerAccount", start)
        block = CLIENT[start:end]
        self.assertIn("transport.request(API_ROUTE_BY_METHOD.requestRegistrationCode, { email: clean })", block)
        self.assertNotIn("frontId", block)
        self.assertNotIn("requestCourseAccessCode", CLIENT)
        self.assertNotIn("verifyCourseAccessCode", CLIENT)

    def test_course_progress_payload_has_no_extra_consent_field(self):
        start = CLIENT.index("function saveCourseProgress(")
        end = CLIENT.index("function getCourseProgress", start)
        block = CLIENT[start:end]
        self.assertIn("Object.assign(base, { progress: whitelistProgress(progress) })", block)
        self.assertNotIn("consent:", block)

    def test_preferences_allow_true_and_false_with_only_confirmed_fields(self):
        start = CLIENT.index("function setConsentPreferences(")
        end = CLIENT.index("function setCertificateConsent", start)
        block = CLIENT[start:end]
        self.assertIn("saveProgressConsent !== true && saveProgressConsent !== false", block)
        self.assertIn("newsConsent !== true && newsConsent !== false", block)
        self.assertIn("{ sessionToken, saveProgressConsent, newsConsent }", block)
        self.assertNotIn("accessToken", block)
        self.assertNotIn("frontId", block)
        self.assertIn("mfSetConsentPreferences", CLIENT)
        self.assertIn("var saveConsent = accountState.saveProgressConsent", UI)
        self.assertIn("client.setConsentPreferences(saveConsent, consent)", UI)
        self.assertIn("result.saveProgressConsent !== saveConsent || result.newsConsent !== consent", UI)

    def test_learning_state_payload_has_no_extra_consent_and_enforces_size(self):
        start = CLIENT.index("function getLearningState(")
        end = CLIENT.index("function issueCourseCertificate", start)
        block = CLIENT[start:end]
        self.assertIn("{ sessionToken, frontId: settings.frontId }", block)
        self.assertIn("expectedRevision: expectedRevision == null ? 0 : expectedRevision, state", block)
        self.assertNotIn("expectedRevision: expectedRevision == null ? 0 : expectedRevision, state, consent", block)
        self.assertIn("serialized.length > 18000", block)

    def test_certificate_issue_is_explicitly_gated_and_server_assessed(self):
        self.assertIn("globalThis.EUPlusMF_CERTIFICATE_ENABLED === true", CLIENT)
        start = CLIENT.index("function issueCourseCertificate(")
        block = CLIENT[start:CLIENT.index("function validateCourseCertificate", start)]
        self.assertIn("if (!CERTIFICATE_ENABLED)", block)
        self.assertIn("certificateConsent !== true", block)
        self.assertIn("accountState.emailVerified !== true", block)
        self.assertNotIn("saveCourseProgress", block)
        self.assertNotIn("whitelistProgress", block)

    def test_missao_certificate_ui_persists_terms_separately_from_public_display(self):
        app = (ROOT / "app.js").read_text(encoding="utf-8")
        self.assertIn("Li os termos de emissão e autorizo explicitamente", app)
        self.assertIn("await client.setCertificateConsent(true)", app)
        self.assertIn("const requested = publicConsent.checked", app)
        self.assertIn("await client.setCertificateDisplayConsent(requested)", app)
        self.assertIn("await client.getCourseCertificationStatus(course.course_id)", app)
        self.assertIn("certification.courseId !== course.course_id", app)
        self.assertIn("certification.certificateConsent === true", app)
        self.assertIn("const CERTIFICATE_BACKEND_AVAILABLE = true", app)
        self.assertIn("publicConsent.checked = false", app)


if __name__ == "__main__":
    unittest.main()
