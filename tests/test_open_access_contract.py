import unittest
from pathlib import Path

ROOT = Path(__file__).parents[1]

class OpenAccessContractTests(unittest.TestCase):
    def setUp(self):
        self.app = (ROOT / "app.js").read_text(encoding="utf-8")
        self.index = (ROOT / "index.html").read_text(encoding="utf-8")

    def test_boot_and_direct_routes_do_not_wait_for_access_gate(self):
        self.assertIn("let accessMode = 'temporary';", self.app)
        self.assertNotIn("Confirme seu e-mail para acessar", self.app)
        self.assertIn("loadCurriculum();", self.app)
        self.assertIn("if (parts[0] === 'curso'", self.app)
        self.assertIn("if (parts[0] === 'certificado'", self.app)
        self.assertIn("sem código de e-mail ou passe temporário", self.index)

    def test_certificate_requires_explicit_unchecked_consent_and_backend(self):
        self.assertIn("consent.checked = false", self.app)
        self.assertIn("Li e concordo com", self.app)
        self.assertIn("Marque o consentimento explícito", self.app)
        self.assertIn("const CERTIFICATE_BACKEND_AVAILABLE = false", self.app)
        self.assertIn("Nenhum registro foi criado", self.app)
        self.assertNotIn("prepared: true", self.app)

    def test_privacy_source_is_single_canonical_link_and_public_name_is_masked(self):
        source = "https://ails.eumaisempresa.com.br/privacidade/"
        self.assertIn(source, self.index)
        self.assertIn(source, (ROOT / "validar-certificado.html").read_text(encoding="utf-8"))
        self.assertIn("maskName", (ROOT / "validacao/validar-certificado.js").read_text(encoding="utf-8"))

if __name__ == "__main__":
    unittest.main()
