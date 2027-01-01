import json
import re
import unittest
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
OFFICIAL_DOMAINS = ("gov.br", "planalto.gov.br", "who.int", "unesco.org", "unicef.org", "un.org")


class MissaoCurriculumTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.manifest = json.loads((DATA / "cursos.json").read_text(encoding="utf-8"))
        cls.by_id = {course["course_id"]: course for course in cls.manifest}
        cls.sources = [json.loads(path.read_text(encoding="utf-8")) for path in sorted((DATA / "cursos-completos").glob("*.json"))]

    def module(self, course_id, number):
        course = self.by_id[course_id]
        path = DATA / course["module_files"][number - 1]
        return json.loads(path.read_text(encoding="utf-8"))

    def test_ten_courses_seven_modules_and_realistic_workload(self):
        self.assertEqual(len(self.manifest), 10)
        self.assertEqual([course["course_id"] for course in self.manifest], [f"curso-{i:02d}" for i in range(1, 11)])
        self.assertEqual(len(self.sources), 10)
        for course in self.manifest:
            with self.subTest(course=course["course_id"]):
                self.assertEqual(len(course["module_files"]), 7)
                self.assertEqual(course["estimated_workload_hours"], 9)
                self.assertGreaterEqual(len(course["summary"]), 80)
                self.assertEqual(len(course["final_assessment"]["rubric"]), 3)

    def test_lessons_are_substantive_and_books_require_written_evidence(self):
        for course in self.manifest:
            for number in range(1, 8):
                module = self.module(course["course_id"], number)
                with self.subTest(course=course["course_id"], module=number):
                    words = re.findall(r"\b[\wÀ-ÿ’'-]+\b", module["lesson"])
                    self.assertGreaterEqual(len(words), 220)
                    self.assertGreaterEqual(len([p for p in re.split(r"\n\s*\n", module["lesson"]) if p.strip()]), 3)
                    self.assertGreaterEqual(len(module["book_prompt"].strip()), 80)
                    self.assertRegex(module["activity"].lower(), r"\b(?:minuto|minutos)\b")

    def test_module_files_and_quizzes_are_distinct_and_balanced(self):
        counts = [0, 0, 0, 0]
        for course_index, course in enumerate(self.manifest):
            for number, relative_path in enumerate(course["module_files"], start=1):
                with self.subTest(course=course["course_id"], module=number):
                    self.assertEqual(relative_path, f"cursos/{course['course_id']}/modulo-{number:02d}.json")
                    module = self.module(course["course_id"], number)
                    self.assertEqual(module["number"], number)
                    self.assertTrue(module["title"].strip())
                    quiz = module["quiz"]
                    self.assertTrue(quiz["question"].strip())
                    self.assertEqual(len(quiz["options"]), 4)
                    self.assertEqual(len(set(quiz["options"])), 4)
                    self.assertIn(quiz["answer_index"], range(4))
                    self.assertEqual(quiz["answer_index"], (course_index + number - 1) % 4)
                    counts[quiz["answer_index"]] += 1
                    self.assertGreaterEqual(len(quiz["explanation"].strip()), 80)
                    self.assertNotRegex(quiz["explanation"].lower(), r"\b(?:primeira|segunda|terceira|quarta)\s+(?:opção|alternativa|resposta)\b")
                    lengths = [len(option.strip()) for option in quiz["options"]]
                    correct = lengths[quiz["answer_index"]]
                    longest_distractor = max(length for i, length in enumerate(lengths) if i != quiz["answer_index"])
                    self.assertLessEqual(correct, longest_distractor * 1.2)
        self.assertEqual(counts, [17, 18, 18, 17])

    def test_official_references_are_clickable_and_secure(self):
        found = 0
        for course in self.sources:
            for module in course["modules"]:
                for reference in module.get("references", []):
                    found += 1
                    parsed = urlparse(reference["url"])
                    self.assertEqual(parsed.scheme, "https")
                    host = parsed.hostname or ""
                    self.assertTrue(any(host == domain or host.endswith("." + domain) for domain in OFFICIAL_DOMAINS), reference["url"])
                    self.assertTrue(reference["label"].strip())
                    self.assertTrue(reference["description"].strip())
        self.assertGreaterEqual(found, 10)
        self.assertGreater(sum(len(course.get("modules", [])) for course in self.sources if any(m.get("references") for m in course.get("modules", []))), 10)

    def test_each_course_has_an_integrated_written_mini_exam(self):
        for course in self.manifest:
            with self.subTest(course=course["course_id"]):
                assessment = course["final_assessment"]
                for field in ("title", "challenge", "deliverable"):
                    self.assertTrue(assessment[field].strip())
                self.assertEqual(len(assessment["rubric"]), 3)
                self.assertTrue(all(item.strip() for item in assessment["rubric"]))
                self.assertTrue(any(term in (assessment["deliverable"] + assessment["challenge"]).lower() for term in ("evidência", "registro", "plano", "artefato", "decisão")))

    def test_app_keeps_progress_local_and_gates_certificates(self):
        app = (ROOT / "app.js").read_text(encoding="utf-8")
        index = (ROOT / "index.html").read_text(encoding="utf-8")
        progress = (ROOT / "progress.js").read_text(encoding="utf-8")
        self.assertIn("euplus.missao.progress.v1", app)
        self.assertIn("localStorage", app)
        self.assertIn("Continuar de onde parei", app)
        self.assertIn("module.quiz.options", app)
        self.assertIn("shuffleOptionOrder", app)
        self.assertIn("EUPlusProgress.courseProgress", app)
        self.assertIn("window.print()", app)
        self.assertIn("print.classList.add('hidden')", app)
        self.assertIn("savedCertificate?.prepared", app)
        self.assertIn("Certificado de Formação em Propósito e Missão", app)
        self.assertIn("Bruno Vieira", app)
        self.assertIn("Administrador · CRA-ES 28692 · registro em 22/09/2020", app)
        self.assertIn("não equivale a diploma ou credencial acadêmica oficial", app)
        self.assertIn("assets/bruno-vieira-signature.png", app)
        self.assertIn("https://trilhas.eumaisempresa.com.br/missao/validar-certificado.html", app)
        self.assertIn("Carga horária estimada: ${estimatedWorkloadHours}h · ${course.modules.length} módulos", app)
        self.assertIn("BOOK_MIN_CHARS = 80", progress)
        self.assertIn("ASSESSMENT_MIN_CHARS = 150", progress)
        self.assertIn("ASSESSMENT_JUSTIFICATION_MIN_CHARS = 80", progress)
        self.assertIn("if (saved.passed) return;", app)
        self.assertIn("Todo o conteúdo abre diretamente, sem código de e-mail ou passe temporário.", index)
        self.assertNotIn("Sem cadastro", index)
        self.assertIn("window.addEventListener('hashchange', () =>", app)

    def test_every_published_course_has_sustained_estimated_workload_for_certificate(self):
        for course in self.manifest:
            with self.subTest(course=course["course_id"]):
                workload = course.get("estimated_workload_hours")
                self.assertIsInstance(workload, (int, float), "lacuna: curso sem carga horária estimada sustentada")
                self.assertGreater(workload, 0)

    def test_public_catalog_precedes_access_and_matches_course_manifest(self):
        index = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertLess(index.index('id="public-course-summary"'), index.index('id="euplus-sync-root"'))
        self.assertIn('content="EU+ Missão: 10 cursos, 70 módulos e dedicação estimada de 68h20–90h', index)
        summary = index[index.index('id="public-course-summary"'):index.index('</section>', index.index('id="public-course-summary"'))]
        catalog = re.search(r'<ol class="public-course-list"[^>]*>(.*?)</ol>', index, re.S).group(1)
        for course in self.manifest:
            with self.subTest(course=course["course_id"]):
                self.assertIn(f'<strong class="public-course-title">{course["title"]}</strong>', catalog)
                self.assertIn('<span class="public-course-hours">6h50–9h</span>', catalog)
        self.assertIn('<strong>10</strong> cursos', index)
        self.assertIn('<strong>70</strong> módulos', index)
        self.assertIn('<strong>68h20–90h</strong> estimadas', index)
        self.assertIn('<strong>6h50–9h</strong> por curso', index)
        self.assertIn('sem código de e-mail ou passe temporário', summary)
        self.assertNotIn('passe vale por 60 dias', summary)

    def test_footer_links_ecosystem_and_all_published_tracks(self):
        index = (ROOT / "index.html").read_text(encoding="utf-8")
        expected = [
            "https://www.eumaisempresa.com.br",
            "https://trilhas.eumaisempresa.com.br/empreender/",
            "https://trilhas.eumaisempresa.com.br/negocio/",
            "https://trilhas.eumaisempresa.com.br/gestor/",
            "https://trilhas.eumaisempresa.com.br/vida/",
            "https://trilhas.eumaisempresa.com.br/missao/",
        ]
        for link in expected:
            with self.subTest(link=link):
                self.assertIn(link, index)
        self.assertIn("Responsável pela formação: Bruno Vieira", index)
        self.assertIn("CRA-ES 28692", index)
        self.assertIn("registro em 22/09/2020", index)
        self.assertNotIn("EU+ Empresa ·", index)
        self.assertNotIn("número a preencher", index)
        self.assertIn("EU+ MISSÃO", index)
        for marker in ("TODO", "INTERNAL NOTE", "desenvolvimento interno"):
            self.assertNotIn(marker, index)

    def test_pages_workflow_runs_tests_before_deployment(self):
        workflow = (ROOT / ".github" / "workflows" / "pages.yml").read_text(encoding="utf-8")
        self.assertIn("python3 -m unittest discover -s tests -v", workflow)
        self.assertIn("actions/setup-node@v4", workflow)
        self.assertIn("jsdom@22.1.0", workflow)
        self.assertIn("node --test tests/*.js", workflow)
        self.assertIn("find . -type f -name '*.js'", workflow)
        self.assertIn("git diff --check", workflow)
        self.assertIn("needs: test", workflow)
        self.assertIn("actions/deploy-pages@v4", workflow)


if __name__ == "__main__":
    unittest.main()
