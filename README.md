# EU+ Missão

Uma trilha de aprendizagem aplicada sobre propósito, contribuição, conteúdo, legado e sustentabilidade institucional. São **10 cursos × 7 módulos**, com atividades, quizzes formativos, Books preenchíveis, mini-provas escritas e registros locais de conclusão.

## O percurso

A jornada passa por propósito, escuta, impacto, narrativa, curadoria, produção e distribuição de conteúdo, comunidade, governança, recursos institucionais e continuidade. Cada curso tem dedicação estimada de 6h50–9h: sete sessões de aproximadamente 50–60 minutos (5h50–7h) e uma entrega final aplicada de 1–2 horas. A soma para os dez cursos é 68h20–90h. A estimativa inclui leitura, reflexão, atividade, registro no Book e quiz; o tempo real varia. O campo `estimated_workload_hours` mantém o teto de 9h por curso.

O Book de cada curso é opcional, pode ser preenchido e impresso. “Meu volume” reúne os dez Books em um documento imprimível. Os testes de módulo, os registros do Book e a mini-prova são atividades de aprendizagem opcionais: o conteúdo abre e pode ser percorrido sem esses registros. Quando a mini-prova local é concluída, ela exige pelo menos 150 caracteres na entrega, 80 na justificativa e três critérios revisados. O certificado permanece indisponível enquanto o serviço de certificação estiver desligado; quando houver serviço ativo, seus requisitos serão tratados separadamente pelo servidor. O certificado é um registro de conclusão, não diploma ou credencial oficial.

O progresso e os Books são salvos no navegador (`euplus.missao.progress.v1`) e podem ser baixados em uma cópia JSON. A sincronização com Google Drive depende de uma URL de backend fornecida posteriormente.

## Abrir localmente

```bash
python3 -m http.server 8000
```

Abra `http://localhost:8000`. Como o portal carrega arquivos JSON, é preciso servi-lo por HTTP.

## Estrutura e validação

As fontes completas estão em `data/cursos-completos/`. O compilador cria o manifesto `data/cursos.json` e os 70 arquivos individuais em `data/cursos/`.

```bash
python3 scripts/build_curriculum.py
python3 -m unittest discover -s tests -v
node --test tests/test_progress.js
node --check app.js
```

O workflow em `.github/workflows/pages.yml` executa os testes antes de publicar no GitHub Pages. Os dados dos alunos permanecem no navegador.
