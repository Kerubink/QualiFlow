import test from 'node:test';
import assert from 'node:assert/strict';
import {
    addBugToCheck, addEvidence, buildChatSummary, buildCsv, setReadiness, addFinding, approveCard, cardOrder, cardStatus, setCurrentCard, guessEnvironment, addManualCheck, buildHtmlReport, buildMarkdownReport, createSession, finalVerdict,
    isRestorable, mergeCardData, nextPendingId, parseCardList, setCheckNotes, setCheckStatus, setQaVerdict, stripEvidenceImages,
    suggestVerdict, summarize, toBackendSession
} from '../../src/domain/deployValidation.js';

const plan = () => ({
    summary: 'Deploy do filtro',
    preconditions: ['usuário de teste'],
    risks: ['filtro'],
    checks: [
        { id: 'c1', cardRef: 'geral', title: 'Smoke login', category: 'smoke', priority: 'critical', steps: ['Entrar'], expected: 'Entra' },
        { id: 'c2', cardRef: '123', title: 'Filtrar pedidos', category: 'funcional', priority: 'medium', steps: ['Filtrar'], expected: 'Lista filtrada' }
    ]
});
const session = () => createSession({
    environment: 'hml', url: 'https://hml.app', cards: [{ ref: '123', id: '123', title: 'Filtro de pedidos', acceptance_criteria: 'CA1' }], plan: plan()
});

test('parseCardList: ids, links, numeros soltos, texto e duplicados', () => {
    const { cards } = parseCardList([
        '12345 - Filtro de pedidos',
        '- #12346 Cadastro',
        'https://dev.azure.com/org/proj/_workitems/edit/12347',
        '12348, 12349; 12345',
        'Ajuste visual no rodapé',
        '',
        'PBI 12350: Relatório'
    ].join('\n'));
    assert.deepEqual(cards.map((c) => c.id), ['12345', '12346', '12347', '12348', '12349', null, '12350']);
    assert.equal(cards[0].title, 'Filtro de pedidos');
    assert.equal(cards[5].ref, 'T1');
    assert.equal(cards[5].title, 'Ajuste visual no rodapé');
    assert.equal(cards[6].title, 'Relatório');
});

test('parseCardList: limita a 25 cards e avisa', () => {
    const text = Array.from({ length: 30 }, (_, i) => `${1000 + i} item`).join('\n');
    const r = parseCardList(text);
    assert.equal(r.cards.length, 25);
    assert.equal(r.truncated, true);
    assert.deepEqual(parseCardList('').cards, []);
});

test('mergeCardData usa o board quando achou e mantem o texto digitado quando nao', () => {
    const parsed = parseCardList('100 titulo local\nsó texto').cards;
    const out = mergeCardData(parsed, { 100: { title: '<b>Título real</b>', type: 'Bug', description: '<p>d</p>', acceptanceCriteria: 'CA' } });
    assert.equal(out[0].title, 'Título real');
    assert.equal(out[0].description, 'd');
    assert.equal(out[1].title, 'só texto');
    const semBoard = mergeCardData(parsed, {});
    assert.equal(semBoard[0].found, false);
    assert.equal(semBoard[0].title, 'titulo local');
    assert.equal(semBoard[1].found, true);
});

test('estado da sessao e imutavel e atualiza resumo', () => {
    const s0 = session();
    const s1 = setCheckStatus(s0, 'c1', 'passed');
    assert.equal(s0.checks[0].status, 'pending');
    assert.equal(s1.checks[0].status, 'passed');
    assert.equal(setCheckStatus(s1, 'c1', 'xpto'), s1);
    const s2 = setCheckNotes(addEvidence(s1, 'c2', { name: 'a.png', dataUrl: 'data:image/png;base64,AA' }), 'c2', 'quebrou');
    assert.equal(s2.checks[1].evidences.length, 1);
    assert.equal(summarize(s2.checks).percent, 50);
    const s3 = addManualCheck(s2, { title: 'Rodapé quebrado', priority: 'low' });
    assert.equal(s3.checks.length, 3);
    assert.equal(addManualCheck(s3, { title: '  ' }), s3);
    assert.equal(nextPendingId(s3, 'c1'), 'c2');
    assert.equal(nextPendingId(setCheckStatus(setCheckStatus(s3, 'c2', 'passed'), s3.checks[2].id, 'passed'), 'c1'), null);
});

test('suggestVerdict segue as regras do backend', () => {
    const mk = (status, priority = 'medium') => ({ status, priority });
    assert.equal(suggestVerdict([mk('pending')]).verdict, 'inconclusive');
    assert.equal(suggestVerdict([mk('passed'), mk('skipped')]).verdict, 'approved');
    assert.equal(suggestVerdict([mk('passed'), mk('failed', 'low')]).verdict, 'approved_with_caveats');
    assert.equal(suggestVerdict([mk('passed'), mk('pending')]).verdict, 'approved_with_caveats');
    assert.equal(suggestVerdict([mk('passed'), mk('failed', 'high')]).verdict, 'rejected');
    assert.equal(suggestVerdict([mk('blocked', 'critical')]).verdict, 'rejected');
});

test('toBackendSession nao envia imagens e leva bugs e contagem', () => {
    let s = addEvidence(session(), 'c2', { name: 'a.png', dataUrl: 'data:image/png;base64,AAAA' });
    s = addBugToCheck(setCheckStatus(s, 'c2', 'failed'), 'c2', { id: 77, title: 'x' });
    const b = toBackendSession(s, 'erro 500');
    assert.equal(JSON.stringify(b).includes('base64'), false);
    assert.deepEqual(b.checks[1], { id: 'c2', cardRef: '123', title: 'Filtrar pedidos', category: 'funcional', priority: 'medium', expected: 'Lista filtrada', status: 'failed', notes: '', evidenceCount: 1, bugIds: [77] });
    assert.equal(b.console, 'erro 500');
});

test('veredito final: QA > IA > regras', () => {
    let s = setCheckStatus(session(), 'c1', 'passed');
    assert.equal(finalVerdict(s), 'approved_with_caveats');
    s = { ...s, report: { verdict: 'rejected' } };
    assert.equal(finalVerdict(s), 'rejected');
    assert.equal(finalVerdict(setQaVerdict(s, 'approved')), 'approved');
    assert.equal(setQaVerdict(s, 'xx').qaVerdict, '');
});

test('relatorios markdown e html escapam o conteudo e trazem evidencias', () => {
    let s = setCheckStatus(session(), 'c2', 'failed');
    s = addEvidence(setCheckNotes(s, 'c2', '<script>x</script> | quebrou'), 'c2', { name: 'a.png', dataUrl: 'data:image/png;base64,AA' });
    s = addBugToCheck(s, 'c2', { id: 9 });
    s = { ...s, report: { verdict: 'rejected', executiveSummary: 'Resumo', findings: ['F1'], risks: [], recommendations: ['R1'], rollbackAdvice: '', verdictReasons: ['motivo'] } };
    const md = buildMarkdownReport(s);
    assert.match(md, /\*\*Veredito:\*\* Reprovado/);
    assert.match(md, /Bugs: #9/);
    assert.match(md, /\\\| quebrou/);
    assert.match(md, /## Achados/);
    const html = buildHtmlReport(s);
    assert.ok(!html.includes('<script>x'));
    assert.match(html, /&lt;script&gt;/);
    assert.match(html, /<img alt="a.png" src="data:image\/png/);
    assert.match(html, /v-rejected/);
});

test('isRestorable e stripEvidenceImages', () => {
    const s = addEvidence(session(), 'c1', { name: 'a.png', dataUrl: 'data:image/png;base64,AA' });
    assert.equal(isRestorable(s), true);
    assert.equal(isRestorable({ ...s, updatedAt: Date.now() - 8 * 24 * 3600 * 1000 }), false);
    assert.equal(isRestorable(null), false);
    const lite = stripEvidenceImages(s);
    assert.equal(lite.checks[0].evidences[0].dataUrl, undefined);
    assert.equal(lite.checks[0].evidences[0].dropped, true);
});

test('guessEnvironment le o ambiente pelo host e cai em HML', () => {
    assert.equal(guessEnvironment('https://app.prd.empresa.com/x'), 'prd');
    assert.equal(guessEnvironment('https://prod-app.empresa.com'), 'prd');
    assert.equal(guessEnvironment('https://hml.empresa.com'), 'hml');
    assert.equal(guessEnvironment('https://empresa-stg.com'), 'hml');
    assert.equal(guessEnvironment('http://localhost:4200'), 'dev');
    assert.equal(guessEnvironment('https://dev.empresa.com/hml'), 'dev');
    assert.equal(guessEnvironment('https://empresa.com'), 'hml');
});

test('percurso card a card: ordem, situacao, aprovar e achados', () => {
    let s = session();
    s = { ...s, cards: [...s.cards, { ref: '124', id: '124', title: 'Outro' }] };
    assert.deepEqual(cardOrder(s), ['geral', '123', '124']);
    assert.equal(cardStatus(s, '123'), 'pending');
    assert.equal(cardStatus(s, '124'), 'pending'); // sem verificacoes
    s = approveCard(s, '123');
    assert.equal(cardStatus(s, '123'), 'approved');
    assert.equal(s.checks[1].status, 'passed');
    s = addFinding(s, '123', { title: 'Botão some', priority: 'high', notes: 'em 360px' });
    assert.equal(cardStatus(s, '123'), 'findings');
    assert.equal(s.checks.at(-1).status, 'failed');
    assert.equal(s.checks.at(-1).manual, true);
    assert.equal(addFinding(s, '123', { title: ' ' }), s);
    const base = approveCard(session(), 'geral');
    assert.equal(cardStatus(setCheckStatus(base, 'c1', 'blocked'), 'geral'), 'blocked');
    // aprovar nao apaga falhas nem bloqueios
    const mixed = approveCard(setCheckStatus(session(), 'c2', 'failed'), '123');
    assert.equal(mixed.checks[1].status, 'failed');
    assert.equal(setCurrentCard(s, '999'), s);
    assert.equal(setCurrentCard(s, '124').currentRef, '124');
});

test('prontidao entra nos relatorios; resumo de chat e CSV', () => {
    let s = setCheckStatus(setCheckStatus(session(), 'c1', 'passed'), 'c2', 'failed');
    s = addBugToCheck(setCheckNotes(s, 'c2', 'linha "1"\nlinha 2'), 'c2', { id: 55 });
    s = setReadiness(setReadiness(s, 'rollback', true), 'xx', true);
    assert.equal(s.readiness.xx, undefined);
    assert.match(buildMarkdownReport(s), /\[x\] Plano de rollback/);
    assert.match(buildMarkdownReport(s), /\[ \] A versão publicada/);
    assert.match(buildHtmlReport(s), /Prontidão da release/);
    const chat = buildChatSummary(s);
    assert.match(chat, /Validação de deploy HML/);
    assert.match(chat, /\[Média\] Filtrar pedidos \(bug #55\)/);
    const csv = buildCsv(s);
    assert.equal(csv.split('\r\n').length, 3);
    assert.match(csv, /"linha ""1"" linha 2"/);
});

test('parseCardList: secoes Front/Back viram area e o mesmo id nas duas junta as areas', () => {
    const { cards } = parseCardList('Front:\n20861   PJ - Enums\n21081   Baixar zip\n \nBack:\n20060   CRM Histórico\n21081   Baixar zip\nAjuste visual no rodapé');
    assert.deepEqual(cards.map((c) => c.id), ['20861', '21081', '20060', null]);
    assert.deepEqual(cards[1].areas, ['Front', 'Back']);
    assert.deepEqual(cards[2].areas, ['Back']);
    assert.equal(cards.length, 4);
    assert.equal(cards[3].title, 'Ajuste visual no rodapé');
    assert.deepEqual(cards[3].areas, ['Back']);
});
