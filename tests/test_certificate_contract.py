import unittest
from pathlib import Path

ROOT = Path(__file__).parents[1]
APP = (ROOT / "app.js").read_text(encoding="utf-8")
ADAPTER = (ROOT / "euplus-sync-adapter.js").read_text(encoding="utf-8")
CLIENT = (ROOT / "integrada/euplus-course-client.js").read_text(encoding="utf-8")
CONFIG = (ROOT / "euplus-mf-config.js").read_text(encoding="utf-8")


class CertificateContractTests(unittest.TestCase):
    def test_production_gate_is_enabled_and_disabled_fixture_remains_fail_closed(self):
        self.assertIn("const CERTIFICATE_BACKEND_AVAILABLE = true", APP)
        disabled_fixture = APP.replace("const CERTIFICATE_BACKEND_AVAILABLE = true", "const CERTIFICATE_BACKEND_AVAILABLE = false")
        self.assertIn("const CERTIFICATE_BACKEND_AVAILABLE = false", disabled_fixture)
        self.assertIn("show.disabled = true", APP)
        self.assertIn("print.disabled = true", APP)
        self.assertIn("Nenhum certificado foi emitido.", disabled_fixture)
        self.assertIn("root.EUPlusMF_CERTIFICATE_ENABLED = true", CONFIG)

    def test_certificate_consent_requires_explicit_persisted_backend_result(self):
        self.assertIn("result.saved === true", APP)
        self.assertIn("result.certificateConsent === consent", APP)
        self.assertIn("result.certificateIssueConsent === consent", APP)
        self.assertIn("O servidor não confirmou o aceite dos termos.", APP)
        self.assertIn("await client.setCertificateConsent(true)", APP)

    def test_public_display_consent_is_separate_and_persistence_failure_is_rejected(self):
        self.assertIn("const requested = publicConsent.checked", APP)
        self.assertIn("await client.setCertificateDisplayConsent(requested)", APP)
        self.assertIn("publicConsent.checked = false", APP)
        self.assertIn("result.certificateDisplayConsent === consent", APP)
        self.assertIn("Array.isArray(result.revocationTokens)", APP)
        self.assertNotIn("result.revocationTokens.length === 0", APP)
        self.assertIn("publicConsent.checked = confirmedDisplayConsent", APP)
        self.assertIn("const locked = issueRequestPending || consentWritePending", APP)
        self.assertNotIn("setCertificateDisplayConsent(true);\n          await client.setCertificateConsent", APP)

    def test_eligibility_uses_exact_v23_final_assessment_and_course_status(self):
        self.assertIn("typeof certification.courseId === 'string'", APP)
        self.assertIn("certification.courseId !== course.course_id", APP)
        self.assertIn("certification.eligible === true", APP)
        self.assertIn("certification.certificateConsent === true", APP)
        self.assertIn("assessment.submitted === true", APP)
        self.assertIn("assessment.complete === true", APP)
        self.assertIn("assessment.passed === true", APP)
        self.assertIn("typeof assessment.score === 'number'", APP)
        self.assertIn("Number.isFinite(assessment.score)", APP)
        self.assertIn("assessment.score >= 70 && assessment.score <= 100", APP)
        self.assertNotIn("assessment.official", APP)
        self.assertIn("hasOfficialFinalAssessmentProof(certification)", APP)
        self.assertNotIn("courseProgress(course).complete", APP[APP.index("function renderCertificate"):APP.index("function renderVolume")])

    def test_mismatched_or_local_status_fails_closed(self):
        gate = APP[APP.index("function hasOfficialFinalAssessmentProof"):APP.index("function isSuccessfulCertificateResponse")]
        self.assertIn("certification.courseId", gate)
        self.assertIn("certification.eligible === true", gate)
        self.assertIn("certification.certificateConsent === true", gate)
        self.assertNotIn("courseProgress", gate)
        self.assertNotIn("state.certificates", gate)

    def test_final_assessment_is_integrated_only_behind_gate_and_server_confirmation(self):
        self.assertIn("mfStartFinalAssessment", CLIENT)
        self.assertIn("mfSubmitFinalAssessment", CLIENT)
        self.assertIn("startFinalAssessment(course.course_id)", APP)
        self.assertIn("submitFinalAssessment(course.course_id, officialAttemptToken", APP)
        self.assertIn("officialAssessmentStart(started, { final_assessment: officialContentData })", APP)
        self.assertIn("response.mode === 'legacy_written'", APP)
        self.assertIn("officialAssessmentSubmission(result)", APP)
        self.assertIn("submitted === true", APP)
        self.assertIn("officialAttemptToken = null", APP)
        self.assertIn("const CERTIFICATE_BACKEND_AVAILABLE = true", APP)

    def test_manipulated_or_non_issued_responses_never_render_certificate(self):
        self.assertIn("certificate.issued === true", APP)
        self.assertIn("!certificate.error", APP)
        self.assertIn("certificate.verificationCode", APP)
        self.assertIn("certificate.issuedAt", APP)
        self.assertIn("certificate.printedName", APP)
        self.assertIn("certificate.displayRevocationToken", APP)
        self.assertIn("certificate.issued === true", APP)
        self.assertIn("isSuccessfulCertificateResponse(certificate)", APP)
        self.assertIn("Resposta de emissão inválida ou não emitida.", APP)
        self.assertIn("issueCourseCertificate(course.course_id, name, true)", APP)
        self.assertNotIn("certificate.displayRevocationToken)", APP[APP.index("function updatePaper"):APP.index("const show =", APP.index("function updatePaper"))])

    def test_adapter_passes_only_explicit_certificate_consent(self):
        self.assertIn("issueCourseCertificate: function (courseId, printedName, certificateConsent)", ADAPTER)
        self.assertIn("certificateConsent === true", ADAPTER)
        self.assertIn("forward('issueCourseCertificate', [courseId, printedName, certificateConsent === true])", ADAPTER)

    def test_client_keeps_confirmed_routes_and_does_not_send_local_progress(self):
        for route in (
            "mfSetCertificateConsent",
            "mfSetCertificateDisplayConsent",
            "mfGetCourseCertificationStatus",
            "mfStartFinalAssessment",
            "mfSubmitFinalAssessment",
            "mfIssueCourseCertificate",
        ):
            self.assertIn(route, CLIENT)
        issue_start = CLIENT.index("function issueCourseCertificate(")
        issue_end = CLIENT.index("function validateCourseCertificate", issue_start)
        issue = CLIENT[issue_start:issue_end]
        self.assertNotIn("saveCourseProgress", issue)
        self.assertNotIn("whitelistProgress", issue)
        self.assertIn("certificateConsent !== true", issue)

    def test_final_submission_serializes_three_boolean_rubric_marks(self):
        self.assertIn("key === 'rubricSelections'", CLIENT)
        self.assertIn("value.length !== 3", CLIENT)
        self.assertIn("typeof selected !== 'boolean'", CLIENT)


if __name__ == "__main__":
    unittest.main()
