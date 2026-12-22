import { api } from '../lib/api.js';
import { h, toast } from '../lib/dom.js';
import { loadIterations, needsBoard } from '../lib/context.js';
import { badge, bar, field, pageHead, tile } from '../lib/ui.js';
import { chunk, mergeBatch, totals } from '../../shared/estimates.js';
import { DECK, capacityPlan, pokerSummary } from '../../shared/planning.js';

const STATUS = { ok: ['ok', 'Cabe na sprint'], tight: ['warn', 'Apertado'], over: ['bad', 'Estoura a capacidade'] };

export async function renderPlanning(main, ctx, alive) {
    main.append(pageHead('Planejamento', 'Planning poker e capacidade de teste da sprint.'));
    let members = (await api.read('capacity')) || [{ name: 'QA 1', days: 10, hoursPerDay: 6, focus: 1 }];
    let rounds = (await api.read('pokerRounds')) || [];
    if (!alive()) return;

    // ---- Capacidade
    const capBox = h('div', { class: 'card' });
    const hours = h('input', { class: 'input', type: 'number', min: '0', step: '0.5', value: '0', style: 'max-width:140px', 'aria-label': 'Horas de teste necessárias' });
    const aiBtn = h('button', { class: 'btn', disabled: Boolean(needsBoard(ctx.settings, ctx)) }, '✦ Estimar horas da sprint com IA');
    const persistMembers = () => api.write('capacity', members);
    const drawCap = () => {
        const plan = capacityPlan(members, hours.value);
        capBox.replaceChildren(h('h3', {}, 'Capacidade de teste'), h('p', { class: 'sub' }, 'Dias úteis × horas por dia × % de foco em teste.'),
            ...members.map((m, i) => h('div', { class: 'row', style: 'margin-bottom:8px' },
                h('input', { class: 'input', value: m.name, style: 'max-width:140px', 'aria-label': 'Nome', oninput: (e) => { m.name = e.target.value; persistMembers(); } }),
                numInput(m.days, 'Dias', (v) => { m.days = v; persistMembers(); drawCap(); }), numInput(m.hoursPerDay, 'h/dia', (v) => { m.hoursPerDay = v; persistMembers(); drawCap(); }), numInput(Math.round((m.focus ?? 1) * 100), '% foco', (v) => { m.focus = v / 100; persistMembers(); drawCap(); }),
                h('button', { class: 'btn sm danger', onclick: () => { members.splice(i, 1); persistMembers(); drawCap(); } }, '✕'))),
            h('button', { class: 'btn sm', onclick: () => { members.push({ name: `QA ${members.length + 1}`, days: 10, hoursPerDay: 6, focus: 1 }); persistMembers(); drawCap(); } }, '+ Pessoa'),
            h('div', { class: 'section-title' }, 'Demanda'), h('div', { class: 'row' }, field('Horas de teste necessárias', hours), aiBtn),
            h('div', { class: 'grid cols-3', style: 'margin-top:12px' }, tile('Disponível', `${plan.available} h`), tile('Necessário', `${plan.need} h`), tile('Folga', `${plan.gap} h`)),
            h('div', { style: 'margin-top:12px' }, bar(Math.min(100, plan.loadPct), plan.status === 'ok' ? 'ok' : plan.status === 'tight' ? 'warn' : 'bad'), h('div', { class: 'row', style: 'margin-top:8px' }, badge(`${plan.loadPct}% da capacidade`), badge(STATUS[plan.status][1], STATUS[plan.status][0]))));
    };
    hours.oninput = drawCap;
    aiBtn.onclick = async () => {
        aiBtn.disabled = true; aiBtn.textContent = 'Estimando…';
        try {
            const iterations = await loadIterations();
            const path = ctx.settings.iterationPath || iterations[0]?.path;
            const data = await api.board('sprintEstimation', { iterationPath: path });
            let sug = {};
            for (const batch of chunk(data.unestimated)) {
                try { sug = mergeBatch(sug, batch, await api.estimates({ cards: batch, reference: data.reference })); } catch (e) { sug = mergeBatch(sug, batch, [], e.message); }
            }
            const t = totals(data.unestimated, sug);
            hours.value = String(t.testHours); drawCap();
            toast(`${t.suggested} card(s) estimados (${t.failed} falharam).`, t.failed ? 'error' : 'ok');
        } catch (error) { toast(error.message, 'error'); }
        aiBtn.disabled = false; aiBtn.textContent = '✦ Estimar horas da sprint com IA';
    };

    // ---- Poker
    const pokerBox = h('div', { class: 'card' });
    let current = { card: '', votes: {} };
    const drawPoker = () => {
        const sum = pokerSummary(current.votes);
        const name = h('input', { class: 'input', placeholder: 'Participante', style: 'max-width:160px', 'aria-label': 'Participante' });
        const vote = h('select', { class: 'input', style: 'max-width:90px', 'aria-label': 'Voto' }, DECK.map((d) => h('option', { value: d }, d)));
        const cardIn = h('input', { class: 'input', placeholder: 'Card / história em votação', value: current.card, 'aria-label': 'Card em votação', oninput: (e) => { current.card = e.target.value; } });
        pokerBox.replaceChildren(h('h3', {}, 'Planning poker'), h('p', { class: 'sub' }, 'Registre o voto de cada pessoa (o facilitador digita) e veja o consenso.'), cardIn,
            h('div', { class: 'row', style: 'margin:8px 0' }, name, vote, h('button', { class: 'btn', onclick: () => { if (!name.value.trim()) return; current.votes[name.value.trim()] = vote.value; drawPoker(); } }, 'Registrar voto')),
            h('div', { class: 'row', style: 'margin-bottom:8px' }, Object.entries(current.votes).map(([n, v]) => badge(`${n}: ${v}`, 'info'))),
            sum.numeric ? h('div', { class: 'row' }, badge(`Mediana ${sum.median}`), badge(`Faixa ${sum.min}–${sum.max}`), badge(sum.consensus ? 'Consenso' : 'Sem consenso: conversem sobre os extremos', sum.consensus ? 'ok' : 'warn'), badge(`Sugestão: ${sum.suggestion} pts`, 'info')) : null,
            h('div', { class: 'row', style: 'margin-top:12px' }, h('button', { class: 'btn primary', disabled: !sum.numeric || !current.card.trim(), onclick: () => { rounds = [{ card: current.card.trim(), points: sum.suggestion, consensus: sum.consensus, at: Date.now() }, ...rounds].slice(0, 100); api.write('pokerRounds', rounds); current = { card: '', votes: {} }; drawPoker(); } }, 'Fechar rodada'), h('button', { class: 'btn', onclick: () => { current.votes = {}; drawPoker(); } }, 'Limpar votos')),
            rounds.length ? h('div', { class: 'list', style: 'margin-top:12px' }, rounds.slice(0, 8).map((r) => h('div', { class: 'item row', style: 'justify-content:space-between' }, h('span', {}, r.card), badge(`${r.points} pts`, r.consensus ? 'ok' : 'warn')))) : null);
    };
    main.append(h('div', { class: 'grid cols-2' }, capBox, pokerBox));
    drawCap(); drawPoker();
}

function numInput(value, label, onChange) {
    return h('input', { class: 'input', type: 'number', min: '0', value: String(value), style: 'max-width:90px', title: label, 'aria-label': label, placeholder: label, oninput: (e) => onChange(Number(e.target.value) || 0) });
}
