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

    def test_certificate_requires_separate_unchecked_consents_and_backend(self):
        self.assertIn("consent.checked = false", self.app)
        self.assertIn("publicConsent.checked = false", self.app)
        self.assertIn("show.disabled = true", self.app)
        self.assertIn("nota mínima de 70%", self.app)
        self.assertIn("const CERTIFICATE_BACKEND_AVAILABLE = true", self.app)
        disabled_fixture = self.app.replace("const CERTIFICATE_BACKEND_AVAILABLE = true", "const CERTIFICATE_BACKEND_AVAILABLE = false")
        self.assertIn("const CERTIFICATE_BACKEND_AVAILABLE = false", disabled_fixture)
        self.assertIn("Nenhum registro foi criado", disabled_fixture)
        self.assertNotIn("prepared: true", self.app)

    def test_certificate_is_not_gated_by_local_course_activities(self):
        self.assertIn("Cadastro autenticado: necessário.", self.app)
        self.assertIn("Termos explícitos de emissão: necessários", self.app)
        self.assertIn("Avaliação final no servidor: nota mínima de 70%.", self.app)
        self.assertIn("Books, testes de módulo, outras atividades e a mini-prova local são progresso opcional", self.app)
        self.assertIn("print.disabled = true", self.app)
        self.assertNotIn("recordCompletionDates();", self.app)

    def test_privacy_source_is_single_canonical_link_and_public_result_is_minimal(self):
        source = "https://ails.eumaisempresa.com.br/privacidade/"
        self.assertIn(source, self.index)
        self.assertIn(source, (ROOT / "validar-certificado.html").read_text(encoding="utf-8"))
        validation = (ROOT / "validacao/validar-certificado.js").read_text(encoding="utf-8")
        self.assertIn("function hasExactKeys(value, expected)", validation)
        self.assertIn("hasExactKeys(raw, ['valid'])", validation)
        self.assertIn("hasExactKeys(raw, ['date', 'firstName', 'valid'])", validation)
        self.assertIn("function validIsoDate(value)", validation)
        self.assertIn("firstName.trim() !== raw.firstName", validation)
        self.assertIn("value.textContent = pair[1]", validation)
        self.assertIn("['Primeiro nome'", validation)
        self.assertIn("['Data de conclusão'", validation)
        self.assertNotIn("certificate.frontId", validation)
        self.assertNotIn("certificate.courseName", validation)
        self.assertNotIn("certificate.serial", validation)
        self.assertNotIn("certificate.status", validation)

if __name__ == "__main__":
    unittest.main()
