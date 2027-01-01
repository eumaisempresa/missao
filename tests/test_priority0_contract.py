import pathlib
import unittest

ROOT = pathlib.Path(__file__).parents[1]
APP = (ROOT / "app.js").read_text()
PROGRESS = (ROOT / "progress.js").read_text()
SYNC = (ROOT / "integrada/euplus-sync-ui.js").read_text()

class Priority0Contract(unittest.TestCase):
    def test_official_availability_is_fail_closed_and_distinct(self):
        self.assertIn("officialAvailabilityConfirmed", APP)
        self.assertIn("Prova oficial indisponível", APP)
        self.assertIn("MINI-PROVA DE ESTUDO", APP)
        self.assertIn("PROVA OFICIAL DO SERVIÇO", APP)
        self.assertIn("!officialAvailabilityConfirmed", APP)
        self.assertIn("!officialAttemptToken", APP)

    def test_certificate_requires_remote_official_eligibility(self):
        self.assertIn("certificationEligible", APP)
        self.assertIn("hasOfficialFinalAssessmentProof(certification)", APP)
        self.assertIn("certificationEligible !== true", APP)
        self.assertIn("Books, quizzes, atividades e progresso são opcionais", APP)

    def test_registration_has_links_and_validates_before_request(self):
        self.assertIn('href="https://ails.eumaisempresa.com.br/privacidade/"', SYNC)
        self.assertNotIn('href="https://trilhas.eumaisempresa.com.br/termos/"', SYNC)
        self.assertIn("if (!validEmail(profile.email))", SYNC)
        self.assertIn("será validado ao criar o cadastro", SYNC)

    def test_book_is_not_progression_requirement(self):
        self.assertIn("passedModules === modules.length && assessment", PROGRESS)
        self.assertNotIn("passedModules === modules.length && completedBooks === modules.length && assessment", PROGRESS)
        self.assertIn("if (!passed) {", APP)

if __name__ == "__main__":
    unittest.main()
