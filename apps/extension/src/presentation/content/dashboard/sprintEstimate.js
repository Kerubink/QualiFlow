import { sendRuntimeMessage } from '../shared/runtime.js';
import { escapeHtml, getDashboardTypeStyle } from './helpers.js';
import { RuntimeActions } from '../../../contracts/runtimeActions.js';
import {
    chunkCards, confidenceLabel, formatHours, mergeBatchResult, summarizeEstimates, suggestionsToText
} from '../../../domain/sprintEstimate.js';

// Cada execucao tem um id: respostas de uma execucao antiga (outra sprint, novo clique) sao ignoradas.
let runId = 0;

export function renderSprintEstimate() {
    const container = document.getElementById('qualiflow-dashboard-estimate');
    if (!container) return;

    container.innerHTML = `
        <h3 class="qualiflow-dep-heading">Estimar Sprint</h3>
        <p class="qualiflow-est-lead">Sugere story points para os cards da sprint que ainda estão sem pontuação, considerando critérios de aceite, detalhe técnico, CTs que poderiam ser criados e tempo de teste. <strong>Nada é alterado no Azure DevOps.</strong></p>
        <div class="qualiflow-select-group qualiflow-dep-spaced">
            <label for="qualiflow-est-sprint">Sprint / Iteration:</label>
            <select id="qualiflow-est-sprint" class="qualiflow-select-input"><option value="">Carregando sprints...</option></select>
        </div>
        <button type="button" id="qualiflow-est-run" class="qualiflow-btn qualiflow-btn-primary qualiflow-dep-spaced" disabled>Sugerir pontuação</button>
        <div id="qualiflow-est-out" aria-live="polite"></div>
    `;

    const select = container.querySelector('#qualiflow-est-sprint');
    const button = container.querySelector('#qualiflow-est-run');
    button.addEventListener('click', () => runEstimate(select.value, button));

    sendRuntimeMessage({ action: RuntimeActions.GET_PROJECT_ITERATIONS }, (response) => {
        if (response?.error) {
            select.innerHTML = `<option value="">Erro: ${escapeHtml(response.error)}</option>`;
            return;
        }
        const sprints = (response?.data || []).map((s) => s.path || s);
        if (sprints.length === 0) {
            select.innerHTML = '<option value="">Nenhuma sprint encontrada</option>';
            return;
        }
        select.innerHTML = sprints.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s.split('\\').pop())}</option>`).join('');
        button.disabled = false;
    });
}

function runEstimate(iterationPath, button) {
    const out = document.getElementById('qualiflow-est-out');
    if (!out || !iterationPath) return;
    const myRun = ++runId;

    button.disabled = true;
    button.textContent = 'Analisando...';
    out.innerHTML = '<div class="qualiflow-loading">Buscando os cards da sprint...</div>';

    const finish = () => {
        if (myRun !== runId) return;
        button.disabled = false;
        button.textContent = 'Sugerir pontuação';
    };

    sendRuntimeMessage({ action: RuntimeActions.GET_SPRINT_ESTIMATION, iterationPath }, async (response) => {
        if (myRun !== runId) return;
        if (!response || response.error) {
            out.innerHTML = `<div class="qualiflow-error-box" role="alert">Erro: ${escapeHtml(response?.error || 'sem resposta')}</div>`;
            finish();
            return;
        }

        const { unestimated = [], reference = [], total = 0 } = response.data || {};
        if (unestimated.length === 0) {
            out.innerHTML = `<div class="qualiflow-empty">Nenhum card sem story point nesta sprint (${total} card(s) estimáveis).</div>`;
            finish();
            return;
        }

        let suggestions = {};
        const view = { cards: unestimated, reference, total, pending: true };
        draw(out, view, suggestions);

        for (const batch of chunkCards(unestimated)) {
            const { estimates, error } = await requestBatch(batch, reference);
            if (myRun !== runId) return;
            suggestions = mergeBatchResult(suggestions, batch, estimates, error);
            draw(out, { ...view, pending: true }, suggestions);
        }
        draw(out, { ...view, pending: false }, suggestions);
        finish();
    });
}

function requestBatch(cards, reference) {
    return new Promise((resolve) => {
        sendRuntimeMessage({ action: RuntimeActions.SUGGEST_STORY_POINTS, cards, reference }, (response) => {
            if (!response || response.error) resolve({ error: response?.error || 'sem resposta' });
            else resolve({ estimates: response.estimates || [] });
        });
    });
}

function draw(out, view, suggestions) {
    const { cards, reference, total, pending } = view;
    const sum = summarizeEstimates(cards, suggestions);
    const done = sum.suggested + sum.failed;

    out.innerHTML = `
        <div class="qualiflow-est-summary" role="status">
            <div><strong>${cards.length}</strong> card(s) sem pontuação de ${total} na sprint${reference.length ? ` · calibrado com ${reference.length} já pontuado(s)` : ' · sem cards pontuados para calibrar'}</div>
            <div>${pending ? `Analisando ${done}/${cards.length}...` : `<strong>${sum.points}</strong> pts sugeridos · ~<strong>${sum.testCases}</strong> CTs · <strong>${formatHours(sum.testHours)}</strong> de teste`}${!pending && sum.failed ? ` · ${sum.failed} sem sugestão` : ''}${!pending && sum.lowConfidence ? ` · ${sum.lowConfidence} com confiança baixa` : ''}</div>
        </div>
        <div class="qualiflow-est-list">${cards.map((c) => rowHtml(c, suggestions[c.id])).join('')}</div>
        ${pending ? '' : '<button type="button" id="qualiflow-est-copy" class="qualiflow-btn-inline qualiflow-btn-secondary">Copiar sugestões</button>'}
    `;

    const copy = out.querySelector('#qualiflow-est-copy');
    if (copy) {
        copy.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(suggestionsToText(cards, suggestions));
                copy.textContent = 'Copiado ✔';
            } catch {
                copy.textContent = 'Não foi possível copiar';
            }
        });
    }
}

function safeUrl(url) {
    return /^https?:\/\//i.test(String(url || '')) ? url : '';
}

function rowHtml(card, s) {
    const type = getDashboardTypeStyle(card.type);
    const href = safeUrl(card.url);
    const title = `#${escapeHtml(card.id)} - ${escapeHtml(card.title)}`;
    const head = `
        <div class="qualiflow-est-head">
            <span class="qualiflow-badge qualiflow-badge-${type.variant}">${type.icon} ${escapeHtml(type.label)}</span>
            ${href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" class="qualiflow-est-title">${title}</a>` : `<span class="qualiflow-est-title">${title}</span>`}
        </div>`;

    let body;
    if (!s) {
        body = '<div class="qualiflow-est-wait">Aguardando análise...</div>';
    } else if (s.error) {
        body = `<div class="qualiflow-error-box" role="alert">${escapeHtml(s.error)}</div>`;
    } else {
        const risks = (s.risks || []).map((r) => `<li>${escapeHtml(r)}</li>`).join('');
        body = `
            <div class="qualiflow-est-metrics">
                <span class="qualiflow-est-points" title="Story points sugeridos">${escapeHtml(s.storyPoints)} pts</span>
                <span class="qualiflow-badge qualiflow-badge-${s.confidence === 'high' ? 'success' : s.confidence === 'medium' ? 'info' : 'warning'}">${escapeHtml(confidenceLabel(s.confidence))}</span>
                <span>~${escapeHtml(s.estimatedTestCases ?? '?')} CTs</span>
                <span>${escapeHtml(formatHours(s.testEffortHours))} de teste</span>
                ${card.existing_test_count ? `<span>${escapeHtml(card.existing_test_count)} CT(s) já vinculado(s)</span>` : ''}
            </div>
            <details class="qualiflow-est-why"><summary>Por que esta pontuação</summary>
                <p>${escapeHtml(s.rationale)}</p>
                ${risks ? `<ul>${risks}</ul>` : ''}
            </details>`;
    }
    return `<div class="qualiflow-card qualiflow-est-row">${head}${body}</div>`;
}
