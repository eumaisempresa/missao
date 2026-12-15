import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
OFFICIAL = (
    'Você recebeu aqui conteúdo de qualidade, do tipo que normalmente custaria alto. ' 
    'Nós disponibilizamos para você crescer, com o EU+ ao seu lado, sem colocar preço no valor do seu desenvolvimento. ' 
    'Se a gratidão pelo que aprendeu te move, faça uma contribuição voluntária pelo link. ' 
    'E compartilhe e divulgue nossas trilhas de formação, para que outras pessoas também recebam.'
)

class ContributionInvitationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / 'app.js').read_text(encoding='utf-8')
        cls.css = (ROOT / 'styles.css').read_text(encoding='utf-8')

    def test_official_copy_is_exact_and_appears_once_in_source(self):
        self.assertEqual(1, self.app.count(OFFICIAL))

    def test_invitation_appears_after_assessment_and_only_for_prepared_certificate(self):
        self.assertIn('if (courseProgress(course).assessment)', self.app)
        self.assertIn('panel.appendChild(invitation)', self.app)
        self.assertIn("preparedInvitation.classList.remove('hidden')", self.app)
        self.assertIn("preparedInvitation.classList.add('hidden')", self.app)

    def test_contribution_and_sharing_have_equal_visual_weight(self):
        self.assertIn("link('Contribuição voluntária', 'https://www.asaas.com/000/c/sn1pse2obv3fpi7w', 'button button-primary')", self.app)
        self.assertIn("actionButton('Compartilhar esta trilha', 'button button-primary'", self.app)
        self.assertIn('.contribution-actions .button{width:100%', self.css)

    def test_asaas_destination_is_exact_and_has_no_payment_gate(self):
        self.assertIn('https://www.asaas.com/000/c/sn1pse2obv3fpi7w', self.app)
        self.assertNotIn('pixKey', self.app)
        self.assertNotIn('donationRequired', self.app)


    def test_certificate_uses_the_real_seven_module_outcomes(self):
        import json
        manifest = json.loads((ROOT / 'data/cursos.json').read_text(encoding='utf-8'))[0]
        modules = [json.loads((ROOT / 'data' / path).read_text(encoding='utf-8')) for path in manifest['module_files']]
        self.assertEqual(len(modules), 7)
        self.assertTrue(all(module['outcome'].strip() for module in modules))
        self.assertIn('course.modules.map((module)', self.app)
        self.assertIn("el('p', '', module.outcome)", self.app)

    def test_certificate_copy_signature_and_apps_script_reservation(self):
        self.assertIn('Certificado de Formação em Propósito e Missão', self.app)
        self.assertIn("assets/bruno-vieira-signature.png", self.app)
        self.assertIn('Bruno Vieira', self.app)
        self.assertIn('Administrador · CRA-ES 28692 · registro em 22/09/2020', self.app)
        self.assertIn('Código de verificação: reservado para geração pelo Apps Script', self.app)
        self.assertIn('Página de validação: reservada para o Apps Script', self.app)
        self.assertIn('trilha de formação', self.app)
        self.assertNotIn('verificationCode()', self.app)

if __name__ == '__main__':
    unittest.main()
