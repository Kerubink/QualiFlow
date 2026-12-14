/*
 * Validacao de deploy: estado da sessao (plano + resultados), lista de cards em texto, veredito sugerido e relatorio.
 * Modulo PURO (sem DOM, chrome.* ou fetch). Todas as funcoes de estado devolvem uma NOVA sessao.
 */
import { escapeHtmlText, plainText } from './runReport.js';

export const MAX_CARDS = 25;
export const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export const ENVIRONMENTS = Object.freeze([
    { key: 'dev', label: 'DEV', hint: 'Funcional dos cards; dados de teste livres.' },
    { key: 'hml', label: 'HML', hint: 'Validação completa com regressão; dados de teste permitidos.' },
    { key: 'prd', label: 'PRD', hint: 'Sanidade em produção: somente leitura sempre que possível.' }
]);
export const STATUSES = Object.freeze([
    { key: 'pending', label: 'Pendente' },
    { key: 'passed', label: 'Aprovado' },
    { key: 'failed', label: 'Reprovado' },
    { key: 'blocked', label: 'Bloqueado' },
    { key: 'skipped', label: 'Não aplicável' }
]);
export const PRIORITIES = Object.freeze([
    { key: 'critical', label: 'Crítica' }, { key: 'high', label: 'Alta' },
    { key: 'medium', label: 'Média' }, { key: 'low', label: 'Baixa' }
]);
export const CATEGORIES = Object.freeze([
    'smoke', 'funcional', 'regressao', 'negativo', 'visual', 'compatibilidade', 'desempenho', 'seguranca', 'dados', 'configuracao'
]);
export const VERDICTS = Object.freeze([
    { key: 'approved', label: 'Aprovado' },
    { key: 'approved_with_caveats', label: 'Aprovado com ressalvas' },
    { key: 'rejected', label: 'Reprovado' },
    { key: 'inconclusive', label: 'Inconclusivo' }
]);

const labelOf = (list, key, fallback = '') => list.find((i) => i.key === key)?.label || fallback || String(key ?? '');
export const statusLabel = (k) => labelOf(STATUSES, k, 'Pendente');
export const priorityLabel = (k) => labelOf(PRIORITIES, k, 'Média');
export const verdictLabel = (k) => labelOf(VERDICTS, k, 'Inconclusivo');
export const environmentLabel = (k) => labelOf(ENVIRONMENTS, k, 'HML');
export const isStatus = (k) => STATUSES.some((s) => s.key === k);

/** Ambiente provavel pelo endereco da pagina (o QA confirma na tela). Sem pista, HML. */
export function guessEnvironment(url) {
    const host = String(url ?? '').toLowerCase().replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
    if (/(^|[.\-_])(prd|prod|producao|production)([.\-_]|$)/.test(host)) return 'prd';
    if (/(^|[.\-_])(hml|homolog|homologacao|staging|stg|uat)([.\-_]|$)/.test(host)) return 'hml';
    if (/(^|[.\-_])(dev|develop|desenvolvimento|local|localhost)([.\-_]|$)/.test(host)) return 'dev';
    return 'hml';
}

// ----------------------------------------------------------------------------- lista de cards em texto

const URL_ID = /_workitems\/edit\/(\d+)/i;
const HASH_ID = /#(\d{3,})/;
const LEAD_ID = /^\s*(?:(?:pbi|bug|us|card|task)\s*[:#-]?\s*)?(\d{3,})\b[\s:.\-–—)]*/i;
const ONLY_NUMBERS = /^[\s\d,;#]+$/;

function stripBullet(line) {
    return line.replace(/^\s*(?:[-*•]|\d+[.)])\s+(?=\S)/, '').trim();
}

const SECTION_ONLY = /^(?:[\p{L}][\p{L} /&+-]{0,28}):\s*$/u;

/**
 * Le a lista colada pelo QA. Cada linha e um card: com id do board (numero, #123 ou link) ou so texto.
 * Uma linha so com numeros ("123, 456") vira varios cards. Uma linha curta sem id terminada em ":" ("Front:", "Back:")
 * e um TITULO DE SECAO: os cards abaixo recebem essa area, e o mesmo id repetido em varias secoes vira um card so com todas
 * as areas. Devolve { cards: [{ ref, id, title, areas }], truncated }.
 */
export function parseCardList(text) {
    const cards = [];
    const byId = new Map();
    let textCount = 0;
    let area = '';
    const push = (id, title) => {
        if (id) {
            const known = byId.get(id);
            if (known) {
                if (area && !known.areas.includes(area)) known.areas.push(area);
                if (!known.title && title) known.title = title;
                return;
            }
            const card = { ref: id, id, title: title || '', areas: area ? [area] : [] };
            byId.set(id, card);
            cards.push(card);
        } else if (title) {
            textCount += 1;
            cards.push({ ref: `T${textCount}`, id: null, title, areas: area ? [area] : [] });
        }
    };
    for (const raw of String(text ?? '').split(/\r?\n/)) {
        const line = stripBullet(raw);
        if (!line) continue;
        if (ONLY_NUMBERS.test(line)) {
            (line.match(/\d{3,}/g) || []).forEach((n) => push(n, ''));
            continue;
        }
        const id = (line.match(URL_ID) || line.match(HASH_ID) || line.match(LEAD_ID) || [])[1] || null;
        if (!id && SECTION_ONLY.test(line)) { area = line.replace(/:\s*$/, '').trim(); continue; }
        let title = line.replace(/https?:\/\/\S+/g, '').replace(LEAD_ID, '').replace(HASH_ID, '').replace(/\s+/g, ' ').trim();
        if (id && title === line) title = '';
        push(id, title || (id ? '' : line));
    }
    return { cards: cards.slice(0, MAX_CARDS), truncated: cards.length > MAX_CARDS };
}

/** Une os cards lidos do texto com os dados do board (quando o id foi encontrado). */
export function mergeCardData(parsed, fetchedById = {}) {
    return parsed.map((c) => {
        const f = c.id ? fetchedById[c.id] : null;
        return {
            ref: c.ref,
            id: c.id,
            title: plainText(f?.title) || c.title || (c.id ? `Card ${c.id}` : ''),
            type: f?.type || '',
            description: plainText(f?.description),
            acceptance_criteria: plainText(f?.acceptanceCriteria),
            url: f?.url || '',
            areas: c.areas || [],
            found: !c.id || !!f
        };
    });
}

/** Cards enviados ao backend (sem o que e so da tela). */
export const cardsForBackend = (cards) => cards.map(({ ref, title, type, description, acceptance_criteria: ac, areas }) => (
    { ref, title, type, description, acceptance_criteria: ac, area: (areas || []).join(' + ') }));

// ----------------------------------------------------------------------------- sessao

let seq = 0;
const uid = (p) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

/** Sessao nova a partir do plano devolvido pela IA. */
export function createSession({ environment, url = '', version = '', cards, plan, now = Date.now() }) {
    return {
        id: uid('dv'),
        createdAt: now,
        updatedAt: now,
        environment,
        url,
        version,
        cards: cards.map((c) => ({ ...c })),
        summary: plan.summary || '',
        preconditions: [...(plan.preconditions || [])],
        risks: [...(plan.risks || [])],
        checks: (plan.checks || []).map((c) => ({ ...c, status: 'pending', notes: '', evidences: [], bugs: [], updatedAt: 0 })),
        generalNotes: '',
        qaVerdict: '',
        readiness: {},
        currentRef: '',
        report: null
    };
}

const touch = (s) => ({ ...s, updatedAt: Date.now() });
const mapCheck = (s, id, fn) => touch({ ...s, checks: s.checks.map((c) => (c.id === id ? { ...fn(c), updatedAt: Date.now() } : c)) });

export const setCheckStatus = (s, id, status) => (isStatus(status) ? mapCheck(s, id, (c) => ({ ...c, status })) : s);
export const setCheckNotes = (s, id, notes) => mapCheck(s, id, (c) => ({ ...c, notes: String(notes ?? '') }));
export const addEvidence = (s, id, ev) => mapCheck(s, id, (c) => ({ ...c, evidences: [...c.evidences, { id: uid('ev'), at: Date.now(), ...ev }] }));
export const removeEvidence = (s, id, evId) => mapCheck(s, id, (c) => ({ ...c, evidences: c.evidences.filter((e) => e.id !== evId) }));
export const addBugToCheck = (s, id, bug) => mapCheck(s, id, (c) => ({ ...c, bugs: [...c.bugs, bug] }));
export const setGeneralNotes = (s, text) => touch({ ...s, generalNotes: String(text ?? '') });
export const setQaVerdict = (s, key) => touch({ ...s, qaVerdict: VERDICTS.some((v) => v.key === key) ? key : '' });
export const setReport = (s, report) => touch({ ...s, report });

/** Verificacao criada pelo QA durante a navegacao (algo que apareceu e nao estava no plano). */
export function addManualCheck(s, { title, cardRef = 'geral', priority = 'medium', category = 'funcional', expected = '' }) {
    const name = String(title || '').trim();
    if (!name) return s;
    const check = {
        id: uid('m'), cardRef, title: name, category, priority, steps: [], expected: expected.trim() || 'Comportamento correto e sem erros.',
        status: 'pending', notes: '', evidences: [], bugs: [], manual: true, updatedAt: Date.now()
    };
    return touch({ ...s, checks: [...s.checks, check] });
}

// ----------------------------------------------------------------------------- percurso card a card

/** Ordem do percurso: smoke geral primeiro, depois os cards na ordem em que o QA colou a lista. */
export function cardOrder(s) {
    const refs = s.cards.map((c) => c.ref);
    return s.checks.some((c) => c.cardRef === 'geral') ? ['geral', ...refs] : refs;
}

/** Situacao do card: approved (tudo aprovado), findings (ha falha ou achado), blocked, partial ou pending. */
export function cardStatus(s, ref) {
    const list = s.checks.filter((c) => c.cardRef === ref);
    if (!list.length) return 'pending';
    if (list.some((c) => c.status === 'failed')) return 'findings';
    if (list.some((c) => c.status === 'blocked')) return 'blocked';
    if (list.every((c) => c.status === 'passed' || c.status === 'skipped')) return 'approved';
    return list.some((c) => c.status !== 'pending') ? 'partial' : 'pending';
}

/** Aprova o card: as verificacoes ainda pendentes viram aprovadas (falhas e bloqueios nao mudam). */
export function approveCard(s, ref) {
    const now = Date.now();
    return touch({ ...s, checks: s.checks.map((c) => (c.cardRef === ref && c.status === 'pending' ? { ...c, status: 'passed', updatedAt: now } : c)) });
}

/** Achado do QA no card: entra como verificacao reprovada, pronta para anotar, anexar evidencia e virar bug. */
export function addFinding(s, ref, { title, priority = 'medium', notes = '' }) {
    const name = String(title || '').trim();
    if (!name) return s;
    const finding = {
        id: uid('f'), cardRef: ref, title: name, category: 'funcional', priority, steps: [], expected: 'Comportamento correto e sem erros.',
        status: 'failed', notes: String(notes).trim(), evidences: [], bugs: [], manual: true, updatedAt: Date.now()
    };
    return touch({ ...s, checks: [...s.checks, finding] });
}

export function setCurrentCard(s, ref) {
    return cardOrder(s).includes(ref) ? { ...s, currentRef: ref } : s;
}

/** Proximo item pendente depois de `fromId` (circular); null se nao houver. */
export function nextPendingId(s, fromId) {
    const list = s.checks;
    const start = Math.max(0, list.findIndex((c) => c.id === fromId));
    for (let i = 1; i <= list.length; i++) {
        const c = list[(start + i) % list.length];
        if (c.status === 'pending') return c.id;
    }
    return null;
}

export function summarize(checks) {
    const n = { total: checks.length, pending: 0, passed: 0, failed: 0, blocked: 0, skipped: 0 };
    checks.forEach((c) => { n[isStatus(c.status) ? c.status : 'pending'] += 1; });
    n.executed = n.passed + n.failed + n.blocked;
    n.percent = n.total ? Math.round(((n.total - n.pending) / n.total) * 100) : 0;
    return n;
}

/** Mesma regra do backend (generation/domain/deploy_validation.py). Retorna { verdict, reasons }. */
export function suggestVerdict(checks) {
    const n = summarize(checks);
    if (n.executed === 0) return { verdict: 'inconclusive', reasons: ['Nenhuma verificação foi executada.'] };
    const blocking = checks.filter((c) => (c.status === 'failed' || c.status === 'blocked') && (c.priority === 'critical' || c.priority === 'high'));
    if (blocking.length) return { verdict: 'rejected', reasons: [`${blocking.length} verificação(ões) de prioridade crítica/alta com falha ou bloqueio.`] };
    const reasons = [];
    if (n.failed) reasons.push(`${n.failed} verificação(ões) reprovada(s) de prioridade média/baixa.`);
    if (n.blocked) reasons.push(`${n.blocked} verificação(ões) bloqueada(s).`);
    if (n.pending) reasons.push(`${n.pending} verificação(ões) não executada(s).`);
    return reasons.length ? { verdict: 'approved_with_caveats', reasons } : { verdict: 'approved', reasons: ['Todas as verificações aprovadas.'] };
}

/** Sessao enviada ao backend: sem imagens, so a contagem de evidencias e os ids dos bugs. */
export function toBackendSession(s, consoleText = '') {
    return {
        environment: s.environment,
        url: s.url,
        version: s.version,
        cards: s.cards.map((c) => ({ ref: c.ref, title: c.title, acceptance_criteria: c.acceptance_criteria })),
        checks: s.checks.map((c) => ({
            id: c.id, cardRef: c.cardRef, title: c.title, category: c.category, priority: c.priority, expected: c.expected,
            status: c.status, notes: c.notes, evidenceCount: c.evidences.length, bugIds: c.bugs.map((b) => b.id)
        })),
        generalNotes: s.generalNotes,
        console: consoleText
    };
}

/** Contexto do chat com a IA: sessao + item em foco. */
export const toChatContext = (s, focusCheckId, consoleText) => ({ session: toBackendSession(s, consoleText), focusCheckId: focusCheckId || '' });

export function isRestorable(snap, now = Date.now()) {
    return !!(snap && snap.id && Array.isArray(snap.checks) && snap.checks.length && now - (snap.updatedAt || 0) <= SESSION_MAX_AGE_MS);
}

/** Tira as imagens (que pesam) quando a sessao nao cabe no armazenamento; mantem nome e metadados. */
export function stripEvidenceImages(s) {
    return { ...s, checks: s.checks.map((c) => ({ ...c, evidences: c.evidences.map(({ dataUrl, ...rest }) => ({ ...rest, dropped: !!dataUrl || rest.dropped })) })) };
}

// ----------------------------------------------------------------------------- prontidao da release (go/no-go)

/** Checklist de go/no-go usado no mercado em liberacoes: o QA confirma o que nao aparece na tela. */
export const READINESS_ITEMS = Object.freeze([
    { key: 'version', label: 'A versão publicada confere com a release esperada' },
    { key: 'monitoring', label: 'Logs, monitoramento e dashboards conferidos após o deploy' },
    { key: 'data', label: 'Migrações de banco e feature flags conferidas' },
    { key: 'rollback', label: 'Plano de rollback conhecido e pronto' },
    { key: 'comms', label: 'Time e interessados avisados do resultado' }
]);

export function setReadiness(s, key, on) {
    if (!READINESS_ITEMS.some((i) => i.key === key)) return s;
    return touch({ ...s, readiness: { ...(s.readiness || {}), [key]: !!on } });
}

const readinessLines = (s) => READINESS_ITEMS.map((i) => `${s.readiness?.[i.key] ? '[x]' : '[ ]'} ${i.label}`);

// ----------------------------------------------------------------------------- relatorio

const cardTitle = (s, ref) => (ref === 'geral' ? 'Verificações gerais' : `[${ref}] ${s.cards.find((c) => c.ref === ref)?.title || ''}`.trim());
const when = (ms) => (ms ? new Date(ms).toLocaleString('pt-BR') : '--');
const list = (items) => (items || []).map((i) => `- ${i}`);

/** Verdict final: o escolhido pelo QA (se houver), senao o da IA, senao o sugerido pelas regras. */
export function finalVerdict(s) {
    return s.qaVerdict || s.report?.verdict || suggestVerdict(s.checks).verdict;
}

function groups(s) {
    const refs = [...new Set(s.checks.map((c) => c.cardRef))];
    return refs.sort((a, b) => (a === 'geral') - (b === 'geral')).map((ref) => ({ ref, title: cardTitle(s, ref), checks: s.checks.filter((c) => c.cardRef === ref) }));
}

export function buildMarkdownReport(s) {
    const n = summarize(s.checks);
    const verdict = finalVerdict(s);
    const L = [`# Relatório de validação de deploy - ${environmentLabel(s.environment)}`, ''];
    L.push(`- **Veredito:** ${verdictLabel(verdict)}`, `- Ambiente: ${environmentLabel(s.environment)}${s.url ? ` (${s.url})` : ''}`);
    if (s.version) L.push(`- Versão: ${s.version}`);
    L.push(`- Validação iniciada em: ${when(s.createdAt)}`, `- Última atualização: ${when(s.updatedAt)}`,
        `- Resultado: ${n.passed} aprovado(s), ${n.failed} reprovado(s), ${n.blocked} bloqueado(s), ${n.skipped} não aplicável(is), ${n.pending} pendente(s) de ${n.total}`);
    if (s.report?.executiveSummary) L.push('', '## Resumo executivo', '', s.report.executiveSummary);
    if (s.report?.verdictReasons?.length) L.push('', `Critério do veredito: ${s.report.verdictReasons.join(' ')}`);
    if (s.report?.findings?.length) L.push('', '## Achados', '', ...list(s.report.findings));
    if (s.report?.risks?.length) L.push('', '## Riscos residuais', '', ...list(s.report.risks));
    if (s.report?.recommendations?.length) L.push('', '## Recomendações', '', ...list(s.report.recommendations));
    if (s.report?.rollbackAdvice) L.push('', '## Rollback', '', s.report.rollbackAdvice);
    L.push('', '## Cards validados', '', ...s.cards.map((c) => `- ${c.ref}${c.id ? '' : ' (sem id)'}: ${c.title}`));
    L.push('', '## Verificações');
    for (const g of groups(s)) {
        L.push('', `### ${g.title}`, '', '| Verificação | Prioridade | Status | Observação |', '|---|---|---|---|');
        for (const c of g.checks) {
            const note = [c.notes, c.bugs.length ? `Bugs: ${c.bugs.map((b) => `#${b.id}`).join(', ')}` : '', c.evidences.length ? `${c.evidences.length} evidência(s)` : '']
                .filter(Boolean).join(' · ');
            L.push(`| ${c.title.replace(/\|/g, '\\|')} | ${priorityLabel(c.priority)} | ${statusLabel(c.status)} | ${note.replace(/\|/g, '\\|').replace(/\n/g, ' ')} |`);
        }
    }
    L.push('', '## Prontidão da release (go/no-go)', '', ...readinessLines(s));
    if (s.generalNotes) L.push('', '## Anotações gerais', '', s.generalNotes);
    return L.join('\n') + '\n';
}

export function buildHtmlReport(s) {
    const e = escapeHtmlText;
    const n = summarize(s.checks);
    const verdict = finalVerdict(s);
    const ul = (items) => (items?.length ? `<ul>${items.map((i) => `<li>${e(i)}</li>`).join('')}</ul>` : '');
    const section = (title, body) => (body ? `<h2>${e(title)}</h2>${body}` : '');
    const rows = (g) => g.checks.map((c) => `<tr class="s-${e(c.status)}"><td>${e(c.title)}${c.steps?.length ? `<br><small>${e(c.steps.join(' → '))}</small>` : ''}<br><small>Esperado: ${e(c.expected)}</small></td><td>${e(priorityLabel(c.priority))}</td><td><b>${e(statusLabel(c.status))}</b></td><td>${e(c.notes).replace(/\n/g, '<br>')}${c.bugs.length ? `<br>Bugs: ${c.bugs.map((b) => `#${e(b.id)}`).join(', ')}` : ''}${c.evidences.filter((x) => x.dataUrl && /^data:image\//.test(x.dataUrl)).map((x) => `<br><img alt="${e(x.name)}" src="${e(x.dataUrl)}">`).join('')}</td></tr>`).join('');
    const body = groups(s).map((g) => `<h3>${e(g.title)}</h3><table><thead><tr><th>Verificação</th><th>Prioridade</th><th>Status</th><th>Observação e evidências</th></tr></thead><tbody>${rows(g)}</tbody></table>`).join('');
    return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Validação de deploy - ${e(environmentLabel(s.environment))}</title>
<style>body{font:14px/1.5 system-ui,sans-serif;max-width:1000px;margin:24px auto;padding:0 16px;color:#1b2433}table{border-collapse:collapse;width:100%;margin:8px 0}th,td{border:1px solid #d5dbe5;padding:6px 8px;text-align:left;vertical-align:top}th{background:#f1f4f9}img{max-width:100%;max-height:260px;margin-top:6px;border:1px solid #d5dbe5}.verdict{display:inline-block;padding:4px 12px;border-radius:12px;font-weight:700;background:#e3e7ef}.v-approved{background:#d6f2e0;color:#0d5c2b}.v-approved_with_caveats{background:#fdf0cc;color:#7a5200}.v-rejected{background:#fbdad7;color:#8c1d18}.s-passed b{color:#13803c}.s-failed b{color:#b3261e}.s-blocked b{color:#9a6700}small{color:#5b6677}</style></head><body>
<h1>Relatório de validação de deploy</h1>
<p><span class="verdict v-${e(verdict)}">${e(verdictLabel(verdict))}</span></p>
<ul><li>Ambiente: ${e(environmentLabel(s.environment))}${s.url ? ` (${e(s.url)})` : ''}</li>${s.version ? `<li>Versão: ${e(s.version)}</li>` : ''}<li>Início: ${e(when(s.createdAt))}</li><li>Atualização: ${e(when(s.updatedAt))}</li><li>Resultado: ${n.passed} aprovado(s), ${n.failed} reprovado(s), ${n.blocked} bloqueado(s), ${n.skipped} não aplicável(is), ${n.pending} pendente(s) de ${n.total}</li></ul>
${section('Resumo executivo', s.report?.executiveSummary ? `<p>${e(s.report.executiveSummary)}</p>${s.report.verdictReasons?.length ? `<p><small>Critério: ${e(s.report.verdictReasons.join(' '))}</small></p>` : ''}` : '')}
${section('Achados', ul(s.report?.findings))}${section('Riscos residuais', ul(s.report?.risks))}${section('Recomendações', ul(s.report?.recommendations))}${section('Rollback', s.report?.rollbackAdvice ? `<p>${e(s.report.rollbackAdvice)}</p>` : '')}
<h2>Cards validados</h2>${ul(s.cards.map((c) => `${c.ref}: ${c.title}`))}
<h2>Verificações</h2>${body}
<h2>Prontidão da release (go/no-go)</h2>${ul(readinessLines(s))}
${section('Anotações gerais', s.generalNotes ? `<p>${e(s.generalNotes).replace(/\n/g, '<br>')}</p>` : '')}
</body></html>`;
}

/** Descricao do bug aberto a partir de um item reprovado (HTML do board). */
export function buildBugHtml(s, check, { found, expected, steps, environment = '' }) {
    const e = escapeHtmlText;
    const reproSteps = (steps && steps.length ? steps : check.steps) || [];
    return [
        `<p><b>Validação de deploy:</b> ${e(environmentLabel(s.environment))}${s.url ? ` - ${e(s.url)}` : ''}${s.version ? ` (versão ${e(s.version)})` : ''}</p>`,
        `<p><b>Verificação:</b> ${e(check.title)} (${e(priorityLabel(check.priority))})</p>`,
        `<h3>Comportamento encontrado</h3><p>${e(found || '(não informado)').replace(/\n/g, '<br>')}</p>`,
        `<h3>Comportamento esperado</h3><p>${e(expected || check.expected).replace(/\n/g, '<br>')}</p>`,
        reproSteps.length ? `<h3>Como reproduzir</h3><ol>${reproSteps.map((x) => `<li>${e(x)}</li>`).join('')}</ol>` : '',
        environment ? `<h3>Ambiente</h3><pre>${e(environment)}</pre>` : ''
    ].join('');
}

/** Mensagem curta para colar no Slack/Teams/e-mail com o resultado e o que impede a liberacao. */
export function buildChatSummary(s) {
    const n = summarize(s.checks);
    const verdict = finalVerdict(s);
    const icon = { approved: '✅', approved_with_caveats: '⚠️', rejected: '❌', inconclusive: '❔' }[verdict];
    const problems = s.checks.filter((c) => c.status === 'failed' || c.status === 'blocked');
    const L = [`${icon} Validação de deploy ${environmentLabel(s.environment)}${s.version ? ` v${s.version}` : ''}: ${verdictLabel(verdict)}`,
        `${n.passed} ok · ${n.failed} falha(s) · ${n.blocked} bloqueada(s) · ${n.pending} pendente(s) de ${n.total} verificações em ${s.cards.length} card(s).`];
    if (s.report?.executiveSummary) L.push('', s.report.executiveSummary);
    if (problems.length) {
        L.push('', 'Pontos de atenção:');
        problems.slice(0, 8).forEach((c) => L.push(`- [${priorityLabel(c.priority)}] ${c.title}${c.bugs.length ? ` (bug ${c.bugs.map((b) => `#${b.id}`).join(', ')})` : ''}`));
        if (problems.length > 8) L.push(`- … e mais ${problems.length - 8}`);
    }
    if (s.report?.recommendations?.length) L.push('', `Recomendação: ${s.report.recommendations[0]}`);
    return L.join('\n');
}

/** CSV (ponto e virgula, aspas escapadas) para planilha ou importacao. */
export function buildCsv(s) {
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
    const header = ['Ambiente', 'Card', 'Verificação', 'Categoria', 'Prioridade', 'Status', 'Anotações', 'Bugs', 'Evidências'];
    const rows = s.checks.map((c) => [environmentLabel(s.environment), cardTitle(s, c.cardRef), c.title, c.category, priorityLabel(c.priority),
        statusLabel(c.status), c.notes, c.bugs.map((b) => `#${b.id}`).join(' '), c.evidences.length]);
    return [header, ...rows].map((r) => r.map(cell).join(';')).join('\r\n');
}
