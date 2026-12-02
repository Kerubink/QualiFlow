/*
 * Board simulado (Azure DevOps de mentira) do playground. Guarda work items, test plans/suites, runs e resultados em
 * localStorage (chave 'qf-board:v1'), entao a pagina do board e a do sistema testado enxergam o mesmo estado.
 * Cada funcao devolve o mesmo formato que o backend real devolve (veja apps/api/src/boards/infrastructure/azure).
 */
const KEY = 'qf-board:v1';
export const ORG_URL = 'https://dev.azure.com/playground-org';
export const PROJECT = 'Playground';
const AREA = PROJECT;
export const CURRENT_ITERATION = `${PROJECT}\\Sprint 129`;
const PREVIOUS_ITERATION = `${PROJECT}\\Sprint 128`;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plain = (html) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

function tcSteps(pairs) {
    return pairs.map(([action, expected], i) => ({ order: i + 1, stepId: i + 1, action, expected }));
}

function seed() {
    const wi = (o) => ({
        state: 'Active', tags: '', iterationPath: CURRENT_ITERATION, areaPath: AREA, description: '', acceptance_criteria: '',
        steps: [], relations: [], assignedTo: '', ...o
    });
    const items = [
        wi({
            id: 21081, type: 'Product Backlog Item', title: 'CRM - Cadastro de clientes', tags: 'Frontend; CRM',
            description: '<p>Permitir cadastrar clientes pelo formulário, com validação de CPF, e-mail e telefone.</p>',
            acceptance_criteria: '<div><b>Cenário 1:</b> cadastro válido</div><ul><li>Dado que o usuário preencheu todos os campos obrigatórios</li><li>Quando clicar em Salvar</li><li>Então o cliente deve ser cadastrado e a mensagem "Cliente salvo" exibida</li></ul><div><b>Cenário 2:</b> CPF inválido</div><ul><li>O sistema deve bloquear o salvamento</li><li>A mensagem de erro deve aparecer abaixo do campo</li></ul><div><b>Cenário 3:</b> serviço indisponível</div><ul><li>Uma mensagem clara deve ser exibida, sem detalhes técnicos</li></ul>',
            relations: [{ rel: 'TestedBy', id: 18001 }, { rel: 'TestedBy', id: 18002 }, { rel: 'TestedBy', id: 18003 }, { rel: 'TestedBy', id: 18004 }]
        }),
        wi({
            id: 21090, type: 'Product Backlog Item', title: 'CRM - Edição de cliente', tags: 'Frontend; CRM',
            description: '<p>Permitir editar os dados de um cliente já cadastrado.</p>',
            acceptance_criteria: '<ul><li>Ao abrir a edição, os campos vêm preenchidos com os dados atuais</li><li>Alterar o e-mail para um formato inválido deve exibir "E-mail inválido"</li><li>Ao salvar, a alteração aparece na listagem</li></ul>'
        }),
        wi({
            id: 21095, type: 'Product Backlog Item', title: 'Financeiro - Exportar relatório em CSV', state: 'New', tags: 'Backend; Financeiro',
            description: '<p>Exportar o relatório financeiro do período em CSV.</p>',
            acceptance_criteria: '<ul><li>O arquivo deve conter cabeçalho e uma linha por lançamento</li><li>Datas no formato DD/MM/AAAA</li><li>Períodos sem lançamentos geram arquivo só com o cabeçalho</li></ul>'
        }),
        wi({
            id: 21070, type: 'Product Backlog Item', title: 'CRM - Busca de clientes', state: 'Done', iterationPath: PREVIOUS_ITERATION, tags: 'Frontend; CRM',
            description: '<p>Buscar clientes por nome ou CPF.</p>',
            acceptance_criteria: '<ul><li>A busca retorna clientes cujo nome contém o texto digitado</li><li>Busca por CPF aceita pontuação</li></ul>',
            relations: [{ rel: 'TestedBy', id: 18101 }, { rel: 'TestedBy', id: 18102 }]
        }),
        wi({ id: 21100, type: 'Sustentacao', title: 'Cliente não consegue salvar cadastro (suporte)', state: 'New', tags: 'Suporte', assignedTo: 'Maria Souza' })
    ];
    const tc = (id, title, pairs, extra = {}) => wi({
        id, type: 'Test Case', title, state: 'Design', steps: tcSteps(pairs), tags: 'QA',
        relations: [{ rel: 'TestedBy-Reverse', id: extra.parent }], ...extra
    });
    items.push(
        tc(18001, 'FUNC - Cadastrar cliente com CPF válido', [
            ['Abrir o formulário de cadastro', 'O formulário é exibido com todos os campos'],
            ['Preencher CPF, e-mail e telefone com dados válidos', 'Nenhum campo mostra mensagem de erro'],
            ['Clicar em Salvar', 'O cliente é gravado e a mensagem "Cliente salvo" é exibida']
        ], { parent: 21081 }),
        tc(18002, 'FUNC - Validar CNPJ e CEP no cadastro de empresa', [
            ['Informar um CNPJ válido', 'O campo aceita o valor e preenche a razão social'],
            ['Informar um CEP existente', 'O endereço é preenchido automaticamente']
        ], { parent: 21081 }),
        tc(18003, 'FUNC - Rejeitar e-mail em formato inválido', [
            ['Digitar "abc" no campo e-mail', 'É exibida a mensagem "E-mail inválido"'],
            ['Corrigir para um e-mail válido', 'A mensagem de erro desaparece'],
            ['Enviar o formulário', 'O envio é concluído']
        ], { parent: 21081 }),
        tc(18004, 'FUNC - Exibir erro amigável quando o serviço está indisponível', [
            ['Simular indisponibilidade do serviço', 'O sistema continua respondendo'],
            ['Tentar salvar o cadastro', 'Uma mensagem clara é exibida, sem detalhes técnicos']
        ], { parent: 21081 }),
        tc(18101, 'FUNC - Buscar cliente por nome', [['Digitar parte do nome', 'A lista mostra só clientes que contêm o texto']], { parent: 21070, state: 'Ready' }),
        tc(18102, 'FUNC - Buscar cliente por CPF com pontuação', [['Digitar CPF com pontos e traço', 'O cliente correspondente é exibido']], { parent: 21070, state: 'Ready' })
    );
    return {
        nextId: 22000,
        nextRunId: 9001,
        items: Object.fromEntries(items.map((i) => [i.id, i])),
        // Um Test Plan por sprint; uma suite de requisito por PBI (so o PBI 21070 ja tem suite).
        plans: [
            { id: 701, name: `ECOS Team_Stories_Sprint 128`, iteration: PREVIOUS_ITERATION, active: true, suites: [{ id: 7011, requirementId: 21070 }] },
            { id: 702, name: `ECOS Team_Stories_Sprint 129`, iteration: CURRENT_ITERATION, active: true, suites: [] }
        ],
        runs: {},
        attachments: []
    };
}

export function load() {
    try {
        const raw = localStorage.getItem(KEY);
        if (raw) return JSON.parse(raw);
    } catch { /* estado corrompido: recomeca do seed */ }
    const db = seed();
    save(db);
    return db;
}
export function save(db) {
    localStorage.setItem(KEY, JSON.stringify(db));
}
export function resetBoard() {
    localStorage.removeItem(KEY);
    return load();
}

const urlOf = (id) => `${ORG_URL}/${PROJECT}/_workitems/edit/${id}`;
const rel = (item, kinds) => item.relations.filter((r) => kinds.some((k) => r.rel.includes(k)));

export function stepsToXml(steps) {
    const e = (t) => esc(t);
    return `<steps id="0" last="${steps.length}">${steps.map((s, i) =>
        `<step id="${i + 1}" type="ValidateStep"><parameterizedString isformatted="true">${e(s.action)}</parameterizedString><parameterizedString isformatted="true">${e(s.expected)}</parameterizedString></step>`).join('')}</steps>`;
}

function testCasesOf(db, item) {
    return rel(item, ['TestedBy']).filter((r) => !r.rel.includes('Reverse')).map((r) => db.items[r.id]).filter(Boolean);
}
const childrenOf = (db, item) => rel(item, ['Hierarchy-Forward']).map((r) => db.items[r.id]).filter(Boolean);

function link(a, b, forward, reverse) {
    a.relations.push({ rel: forward, id: b.id });
    b.relations.push({ rel: reverse, id: a.id });
}

function newItem(db, fields) {
    const id = db.nextId++;
    const item = {
        id, state: 'New', tags: '', iterationPath: CURRENT_ITERATION, areaPath: AREA, description: '', acceptance_criteria: '',
        steps: [], relations: [], assignedTo: '', createdAt: Date.now(), ...fields
    };
    db.items[id] = item;
    return item;
}

// ----------------------------------------------------------------- leitura de work items

export function getWorkItem(id) {
    const db = load();
    const item = db.items[id];
    if (!item) throw new Error(`Work item ${id} não encontrado no board simulado.`);
    return {
        id: item.id, url: urlOf(item.id), title: item.title, description: item.description,
        acceptance_criteria: item.acceptance_criteria, type: item.type, tags: item.tags, areaPath: item.areaPath,
        iterationPath: item.iterationPath,
        existing_tests: testCasesOf(db, item).map((t) => ({ id: t.id, title: t.title, description: '', xmlStepsRaw: stepsToXml(t.steps) })),
        org: ORG_URL, project: PROJECT
    };
}

export function listTags() {
    const tags = new Set();
    Object.values(load().items).forEach((i) => String(i.tags).split(';').map((t) => t.trim()).filter(Boolean).forEach((t) => tags.add(t)));
    return [...tags].sort();
}

export function getTestCasesForWorkItem(id) {
    const db = load();
    const item = db.items[id];
    if (!item) return [];
    return testCasesOf(db, item).map((t) => ({ id: t.id, title: t.title, state: t.state, steps: t.steps }));
}

export function getRunnerCards(query) {
    const db = load();
    const q = String(query || '').trim().toLowerCase();
    return Object.values(db.items)
        .filter((i) => i.type !== 'Test Case' && testCasesOf(db, i).length)
        .filter((i) => !q || String(i.id).includes(q) || i.title.toLowerCase().includes(q))
        .map((i) => ({ id: i.id, title: i.title, type: i.type, state: i.state, iterationPath: i.iterationPath, url: urlOf(i.id) }));
}

export function getSupportCards() {
    return Object.values(load().items).filter((i) => i.type === 'Sustentacao').map((i) => ({
        id: i.id, title: i.title, type: i.type, state: i.state, assignedTo: i.assignedTo, requester: 'Cliente Playground',
        tags: i.tags, iterationPath: i.iterationPath, url: urlOf(i.id)
    }));
}

export function getIterations() {
    return [{ name: 'Sprint 129', path: CURRENT_ITERATION }, { name: 'Sprint 128', path: PREVIOUS_ITERATION }];
}

export function getQaDashboard() {
    const db = load();
    const tcInfo = (t) => ({ id: t.id, title: t.title, state: t.state, tags: t.tags, assignedTo: t.assignedTo, url: urlOf(t.id) });
    const parents = Object.values(db.items).filter((i) => i.type !== 'Test Case');
    const items = parents.map((i) => ({
        id: i.id, title: i.title, type: i.type, state: i.state, tags: i.tags, iterationPath: i.iterationPath, url: urlOf(i.id),
        testCases: testCasesOf(db, i).map(tcInfo)
    }));
    return { items, meta: { parentCardsLoaded: items.length, linkedTestsLoaded: items.reduce((n, i) => n + i.testCases.length, 0), standaloneTestsLoaded: 0, totalItemsReturned: items.length } };
}

export function getTestCaseAnalytics() {
    const db = load();
    const cases = Object.values(db.items).filter((i) => i.type === 'Test Case');
    const items = cases.map((t) => {
        const parentId = rel(t, ['TestedBy-Reverse']).map((r) => r.id)[0];
        const p = db.items[parentId];
        return {
            id: t.id, title: t.title, state: t.state, tags: t.tags, iterationPath: t.iterationPath, assignedTo: t.assignedTo, url: urlOf(t.id),
            parentId: p ? p.id : null, parentTitle: p ? p.title : 'Sem card pai vinculado', parentType: p ? p.type : 'Sem tipo',
            parentState: p ? p.state : '', parentTags: p ? p.tags : '', parentIterationPath: p ? p.iterationPath : t.iterationPath,
            parentUrl: p ? urlOf(p.id) : null
        };
    });
    return { items, meta: { testCasesLoaded: items.length, parentLinksDetected: items.length, parentsResolved: new Set(items.map((i) => i.parentId)).size, limitApplied: null, totalTestCasesAvailable: items.length, truncatedByLimit: false } };
}

export function updateWorkItemsState(ids, newState) {
    const db = load();
    ids.forEach((id) => { if (db.items[id]) db.items[id].state = newState; });
    save(db);
    return { success: true, count: ids.length };
}

// ------------------------------------------------------------------ criacao de test cases

export function createTestCase(item, parentData) {
    const db = load();
    const parent = parentData?.id ? db.items[parentData.id] : null;
    const steps = (item.steps || []).map((s, i) => ({ order: i + 1, stepId: i + 1, action: plain(s.action), expected: plain(s.expected) }));
    const tc = newItem(db, {
        type: 'Test Case', title: item.title, state: 'Design', steps, tags: Array.isArray(item.tags) ? item.tags.join('; ') : String(item.tags || ''),
        assignedTo: item.assignedTo || '', iterationPath: parent?.iterationPath || CURRENT_ITERATION
    });
    if (parent) link(parent, tc, 'TestedBy-Forward', 'TestedBy-Reverse');
    save(db);
    return { id: tc.id };
}

// ------------------------------------------------------ test plans, suites, runs e resultados

const newestPlan = (db) => [...db.plans].filter((p) => p.active).sort((a, b) => b.id - a.id)[0];

/** Pontos de teste: so existem para casos cujo PBI tem suite de requisito. Sem suite e com workItemId, cria a suite. */
export function getTestPoints(testCaseIds, workItemId) {
    const db = load();
    const find = () => {
        const out = [];
        for (const plan of [...db.plans].filter((p) => p.active).sort((a, b) => b.id - a.id).slice(0, 3)) {
            for (const suite of plan.suites) {
                const req = db.items[suite.requirementId];
                if (!req) continue;
                const ids = new Set(testCasesOf(db, req).map((t) => t.id));
                testCaseIds.forEach((tcId) => {
                    if (ids.has(Number(tcId)) && !out.some((o) => o.testCaseId === tcId)) {
                        out.push({ testCaseId: tcId, pointId: Number(`${suite.id}${tcId}`), planId: plan.id, suiteId: suite.id });
                    }
                });
            }
        }
        return out;
    };
    let points = find();
    if (!points.length && workItemId && db.items[workItemId]) {
        const plan = newestPlan(db);
        plan.suites.push({ id: db.nextId++, requirementId: Number(workItemId) });
        save(db);
        points = find();
    }
    return points;
}

export function createTestRun(title, planId, pointIds) {
    const db = load();
    const id = db.nextRunId++;
    const run = { id, name: title, planId, state: 'InProgress', results: [], startedAt: Date.now() };
    (pointIds || []).forEach((pid, i) => {
        const tcId = Number(String(pid).slice(String(pid).length - 5));
        run.results.push({ id: id * 100 + i, testCaseId: tcId, testCaseTitle: db.items[tcId]?.title || `CT ${tcId}`, outcome: 'Unspecified', state: 'InProgress', pointId: pid });
    });
    db.runs[id] = run;
    save(db);
    return id;
}

export function addAdhocResults(runId, testCaseIds) {
    const db = load();
    const run = db.runs[runId];
    if (!run) throw new Error(`Run ${runId} não encontrado.`);
    const added = testCaseIds.map((tcId, i) => ({ id: runId * 100 + 50 + i, testCaseId: Number(tcId), testCaseTitle: `Execucao QualiFlow CT ${tcId}`, outcome: 'Unspecified', state: 'InProgress' }));
    run.results.push(...added);
    save(db);
    return added.map((r) => ({ id: r.id, testCase: { id: String(r.testCaseId) }, testCaseTitle: r.testCaseTitle }));
}

export function getRunResults(runId) {
    const run = load().runs[runId];
    if (!run) throw new Error(`Run ${runId} não encontrado.`);
    return run.results.map((r) => ({ id: r.id, testCase: { id: String(r.testCaseId) }, testCaseTitle: r.testCaseTitle, outcome: r.outcome, state: r.state }));
}

export function updateTestResult(runId, resultId, outcome, comment, stepResults, durationMs) {
    const db = load();
    const result = db.runs[runId]?.results.find((r) => r.id === resultId);
    if (!result) throw new Error(`Resultado ${resultId} não encontrado no run ${runId}.`);
    Object.assign(result, { outcome, state: 'Completed', comment: comment || '', stepResults: stepResults || [], durationMs });
    save(db);
    return { success: true };
}

export function completeTestRun(runId, state) {
    const db = load();
    if (db.runs[runId]) db.runs[runId].state = state || 'Completed';
    save(db);
    return { success: true };
}

export function addAttachment(runId, resultId, fileName, base64Content, comment) {
    const db = load();
    const id = `att-${db.attachments.length + 1}`;
    db.attachments.push({ id, runId, resultId, fileName, comment, bytes: Math.round(String(base64Content || '').length * 0.75) });
    save(db);
    return { id };
}

// ------------------------------------------------------------------------ bug e fix

function htmlLines(text) {
    return String(text || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => `<p>${esc(l)}</p>`).join('');
}

export function createBug(title, comment, testCaseId, linkedWorkItemId, severity, attachments) {
    const db = load();
    const parent = db.items[linkedWorkItemId];
    const bug = newItem(db, {
        type: 'Bug', title, reproSteps: comment || '', severity: severity || '', tags: 'QualiFlow',
        iterationPath: parent?.iterationPath || CURRENT_ITERATION, attachments: (attachments || []).map((a) => a.fileName)
    });
    // O Bug do Azure real se liga ao PBI por "Tested By" (reverso) e ao CT de origem, igual ao backend.
    if (parent) link(parent, bug, 'TestedBy-Forward', 'TestedBy-Reverse');
    if (testCaseId && db.items[testCaseId]) link(db.items[testCaseId], bug, 'Related', 'Related');
    save(db);
    return { bugId: bug.id, attachmentErrors: [] };
}

export function createFix(fix) {
    const db = load();
    const parent = db.items[fix.workItemId];
    if (!String(fix.title || '').trim()) throw new Error('Informe o titulo do fix.');
    if (!parent) throw new Error(`PBI pai ${fix.workItemId} não encontrado.`);
    const steps = (fix.reproSteps || []).map((s) => `<li>${esc(s)}</li>`).join('');
    const item = newItem(db, {
        type: 'Fix', title: fix.title.trim(), tags: 'QualiFlow', iterationPath: parent.iterationPath, areaPath: parent.areaPath,
        found: htmlLines(fix.foundBehavior) + (steps ? `<h3>Como reproduzir</h3><ol>${steps}</ol>` : ''),
        expected: htmlLines(fix.expectedBehavior), technical: htmlLines(fix.technicalDetails), attachments: (fix.attachments || []).map((a) => a.fileName)
    });
    link(parent, item, 'Hierarchy-Forward', 'Hierarchy-Reverse'); // Fix e filho (child) do PBI
    save(db);
    return { fixId: item.id, attachmentErrors: [] };
}

// ------------------------------------------------------------------ visao para a UI do board

export function boardSnapshot() {
    const db = load();
    const cards = Object.values(db.items).filter((i) => i.type !== 'Test Case' && i.type !== 'Bug' && i.type !== 'Fix' && i.type !== 'Sustentacao');
    return {
        db,
        cards,
        testCasesOf: (item) => testCasesOf(db, item),
        childrenOf: (item) => childrenOf(db, item),
        linkedBugs: (item) => rel(item, ['TestedBy-Forward']).map((r) => db.items[r.id]).filter((i) => i && i.type === 'Bug'),
        runsOf: (item) => Object.values(db.runs).filter((r) => r.name.includes(`PBI ${item.id}`)).sort((a, b) => b.id - a.id),
        suiteOf: (item) => {
            for (const p of db.plans) {
                const s = p.suites.find((x) => x.requirementId === item.id);
                if (s) return { plan: p, suite: s };
            }
            return null;
        }
    };
}
