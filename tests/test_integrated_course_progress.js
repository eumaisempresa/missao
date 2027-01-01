const assert = require('node:assert/strict');
const test = require('node:test');
const {
  BOOK_MIN_CHARS,
  courseProgress,
  deriveCourseMarkers,
} = require('../integrada/euplus-course-progress.js');

const course = {
  course_id: 'curso-integrado',
  modules: [{ number: 1 }, { number: 2 }],
  final_assessment: { rubric: ['Critério 1'] },
};

function assessment() {
  return {
    completed: true,
    text: 'x'.repeat(150),
    justification: 'x'.repeat(80),
    rubric: { '0': true },
  };
}

test('conclusão integrada não exige Books e não inventa marcadores ausentes', () => {
  const state = {
    modules: { 'curso-integrado': { '1': { passed: true }, '2': { passed: true } } },
    books: { 'curso-integrado': {} },
    assessments: { 'curso-integrado': assessment() },
  };

  const progress = courseProgress(course, state);
  assert.equal(progress.modules, 2);
  assert.equal(progress.books, 0);
  assert.equal(progress.complete, true);

  const markers = deriveCourseMarkers(course, state, 'missao');
  assert.deepEqual(markers.modulos, { '1': { concluido: true }, '2': { concluido: true } });
  assert.deepEqual(markers.books, {});
  assert.deepEqual(markers.avaliacoes, { 'mini-prova': { concluida: true } });
});

test('Book abaixo do mínimo permanece sem marcador sem bloquear conclusão', () => {
  const state = {
    modules: { 'curso-integrado': { '1': { passed: true }, '2': { passed: true } } },
    books: { 'curso-integrado': { '1': 'x'.repeat(BOOK_MIN_CHARS - 1) } },
    assessments: { 'curso-integrado': assessment() },
  };

  assert.equal(courseProgress(course, state).complete, true);
  assert.deepEqual(deriveCourseMarkers(course, state, 'missao').books, {});
});
