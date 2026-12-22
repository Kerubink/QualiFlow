import { api } from '../lib/api.js';
import { h, toast } from '../lib/dom.js';
import { resetIterations } from '../lib/context.js';

function field(label, input, hint) {
    return h('div', { class: 'field' }, h('label', {}, label), input, hint ? h('span', { class: 'hint' }, hint) : null);
}

export async function renderSettings(main, ctx) {
    const s = ctx.settings;
    main.append(h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Configurações'), h('p', {}, 'Mesmo backend e mesmas contas da extensão QualiFlow.'))));
    if (!s.secureStorage) {
        main.append(h('p', { class: 'meta', style: 'margin-bottom:16px' }, 'Chaves e logins ficam salvos neste computador, cifrados com uma chave local.'));
    }
    const save = async (patch, msg = 'Salvo.') => {
        try { ctx.settings = await api.updateSettings(patch); await ctx.refreshSettings(); toast(msg, 'ok'); }
        catch (error) { toast(error.message, 'error'); }
    };

    // Backend
    const backend = h('input', { class: 'input', value: s.backendUrl });
    // IA
    const ai = h('select', { class: 'input' }, ['gemini', 'groq', 'copilot'].map((v) => h('option', { value: v, selected: s.selectedAi === v }, v)));
    const gKey = h('input', { class: 'input', type: 'password', placeholder: s.has_geminiKey ? '•••••••• (salva)' : 'Cole a chave', autocomplete: 'off' });
    const qKey = h('input', { class: 'input', type: 'password', placeholder: s.has_groqKey ? '•••••••• (salva)' : 'Cole a chave', autocomplete: 'off' });
    const gModel = h('input', { class: 'input', value: s.geminiModel, placeholder: 'Padrão do backend' });
    const qModel = h('input', { class: 'input', value: s.groqModel, placeholder: 'Padrão do backend' });

    main.append(h('div', { class: 'grid cols-2' },
        h('div', { class: 'card' }, h('h3', {}, 'Backend'), h('p', { class: 'sub' }, 'Local (http://localhost:3000) ou hospedado.'), field('URL do backend', backend),
            h('button', { class: 'btn primary', onclick: () => save({ backendUrl: backend.value }) }, 'Salvar')),
        h('div', { class: 'card' }, h('h3', {}, 'Inteligência artificial'), h('p', { class: 'sub' }, 'As chaves vão ao backend só no momento do uso.'),
            field('Provedor', ai), field('Chave Gemini', gKey), field('Modelo Gemini', gModel), field('Chave Groq', qKey), field('Modelo Groq', qModel),
            h('button', { class: 'btn primary', onclick: () => save({ selectedAi: ai.value, geminiModel: gModel.value, groqModel: qModel.value, ...(gKey.value ? { geminiKey: gKey.value } : {}), ...(qKey.value ? { groqKey: qKey.value } : {}) }) }, 'Salvar IA'))));

    // Extensao do navegador (ponte local)
    const bridgeBox = h('div', { class: 'card' });
    const drawBridge = async () => {
        let st; try { st = await api.bridgeStatus(); } catch (error) { return bridgeBox.replaceChildren(h('p', {}, error.message)); }
        const pair = st.pairing;
        bridgeBox.replaceChildren(
            h('h3', {}, 'Extensão do navegador'),
            h('p', { class: 'sub' }, st.running ? `Ponte local ativa em 127.0.0.1:${st.port} (só este computador).` : `Ponte local parada. ${st.error}`),
            pair ? h('div', {}, h('div', { class: 'pre', style: 'font-size:var(--qf-text-2xl);letter-spacing:.2em;text-align:center' }, pair.code), h('p', { class: 'hint' }, 'Digite este código nas configurações da extensão (aba QualiFlow Hub). Vale por 5 minutos e só pode ser usado uma vez.')) : null,
            h('div', { class: 'row', style: 'margin:8px 0' }, h('button', { class: 'btn primary', disabled: !st.running, onclick: async () => { await api.bridgePair(); drawBridge(); } }, pair ? 'Gerar novo código' : 'Gerar código de pareamento')),
            st.clients.length ? h('div', { class: 'list' }, st.clients.map((c) => h('div', { class: 'item row', style: 'justify-content:space-between' },
                h('div', {}, h('div', { class: 'title' }, c.client), h('div', { class: 'meta' }, `${c.online ? 'Online' : 'Offline'} · pareada em ${new Date(c.pairedAt).toLocaleDateString('pt-BR')}`)),
                h('button', { class: 'btn sm danger', onclick: async () => { await api.bridgeRevoke(c.id); drawBridge(); } }, 'Desparear')))) : h('p', { class: 'hint' }, 'Nenhuma extensão pareada.'));
    };
    main.append(h('div', { class: 'section-title' }, 'Integração com a extensão'), h('div', { style: 'max-width:640px' }, bridgeBox));
    drawBridge();
    const offBridge = api.on('bridge:changed', () => { if (document.body.contains(bridgeBox)) drawBridge(); else offBridge(); });

    // Contas
    const login = async (provider, button) => {
        button.disabled = true; button.textContent = 'Aguardando o navegador…';
        try { await api.login(provider); await ctx.refreshSettings(); toast('Login concluído.', 'ok'); ctx.go('settings'); }
        catch (error) { toast(error.message, 'error'); ctx.go('settings'); }
    };
    const accountCard = (title, provider, connected, user) => {
        const btn = h('button', { class: 'btn primary' }, connected ? 'Entrar novamente' : 'Entrar');
        btn.onclick = () => login(provider, btn);
        return h('div', { class: 'card' }, h('h3', {}, title), h('p', { class: 'sub' }, connected ? `Conectado: ${user}` : 'Desconectado'),
            h('div', { class: 'row' }, btn, connected ? h('button', { class: 'btn', onclick: async () => { await api.logout(provider); await ctx.refreshSettings(); ctx.go('settings'); } }, 'Sair') : null));
    };
    main.append(h('div', { class: 'section-title' }, 'Contas'),
        h('div', { class: 'grid cols-2' }, accountCard('Azure DevOps (Microsoft)', 'microsoft', s.has_azureSessionToken, s.azureUser), accountCard('GitHub Copilot', 'github', s.has_copilotSessionToken, s.copilotUser), accountCard('Jira (Atlassian)', 'atlassian', s.has_jiraSessionToken, s.jiraUser)));

    const jDomain = h('input', { class: 'input', value: s.jiraDomain, placeholder: 'suaempresa.atlassian.net' });
    const jKey = h('input', { class: 'input', value: s.jiraProjectKey, placeholder: 'Chave do projeto (ex.: PROJ)' });
    const jType = h('input', { class: 'input', value: s.jiraTestIssueType, placeholder: 'Task' });
    const notify = h('input', { type: 'checkbox', checked: s.notifyEnabled, onchange: () => save({ notifyEnabled: notify.checked }, notify.checked ? 'Notificações ligadas.' : 'Notificações desligadas.') });
    main.append(h('div', { class: 'section-title' }, 'Jira e notificações'), h('div', { class: 'grid cols-2' },
        h('div', { class: 'card' }, h('h3', {}, 'Jira'), h('p', { class: 'sub' }, 'Informe o domínio antes de entrar. Usado no Gerador de CTs.'), field('Domínio', jDomain), field('Projeto', jKey), field('Tipo de issue dos testes', jType),
            h('button', { class: 'btn primary', onclick: () => save({ jiraDomain: jDomain.value, jiraProjectKey: jKey.value, jiraTestIssueType: jType.value || 'Task' }) }, 'Salvar Jira')),
        h('div', { class: 'card' }, h('h3', {}, 'Notificações do sistema'), h('p', { class: 'sub' }, 'Avisa (a cada 10 min) quando entram cards de sustentação, voltam para correção ou a sprint ganha problemas de liberação.'), h('label', { class: 'row' }, notify, 'Ativar notificações'))));

    // PAT do Azure (mesmo comportamento da extensao: tem prioridade sobre o login e vai so ao backend)
    const pat = h('input', { class: 'input', type: 'password', placeholder: s.has_azurePat ? '•••••••• (salvo)' : 'Cole o PAT', autocomplete: 'off' });
    main.append(h('div', { class: 'section-title' }, 'Azure DevOps com PAT (opcional)'),
        h('div', { class: 'card', style: 'max-width:560px' }, h('p', { class: 'sub' }, 'Alternativa ao login Microsoft. O PAT tem prioridade, é guardado cifrado no cofre do sistema e segue apenas ao backend do QualiFlow. Com PAT, informe a organização e o projeto manualmente.'),
            field('Personal Access Token', pat, 'Escopos: Work Items (leitura e escrita) e Test Management (leitura e escrita).'),
            h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => pat.value.trim() ? save({ azurePat: pat.value }, 'PAT salvo.') : toast('Cole o PAT.', 'error') }, 'Salvar PAT'),
                s.has_azurePat ? h('button', { class: 'btn', onclick: () => save({ azurePat: '' }, 'PAT removido.') }, 'Remover PAT') : null)));

    // Organizacao / projeto
    if (s.has_azureAuth && s.has_azurePat) {
        const orgIn = h('input', { class: 'input', value: s.azureOrg, placeholder: 'https://dev.azure.com/sua-organizacao' });
        const projIn = h('input', { class: 'input', value: s.azureProject, placeholder: 'Nome do projeto' });
        main.append(h('div', { class: 'section-title' }, 'Azure DevOps'),
            h('div', { class: 'card', style: 'max-width:560px' }, field('URL da organização', orgIn), field('Projeto', projIn),
                h('button', { class: 'btn primary', onclick: async () => { resetIterations(); await save({ azureOrg: orgIn.value.replace(/\/+$/, ''), azureProject: projIn.value, iterationPath: '' }); } }, 'Salvar')));
    } else if (s.has_azureSessionToken) {
        const org = h('select', { class: 'input' }, h('option', { value: s.azureOrg }, s.azureOrg || 'Carregando…'));
        const project = h('select', { class: 'input' }, h('option', { value: s.azureProject }, s.azureProject || 'Selecione a organização'));
        const loadProjects = async (orgUrl) => {
            try {
                const projects = await api.board('projects', { orgUrl });
                project.replaceChildren(h('option', { value: '' }, 'Selecione o projeto'), ...projects.map((p) => h('option', { value: p.name, selected: p.name === s.azureProject }, p.name)));
            } catch (error) { toast(error.message, 'error'); }
        };
        org.onchange = () => { project.replaceChildren(); if (org.value) loadProjects(org.value); };
        main.append(h('div', { class: 'section-title' }, 'Azure DevOps'),
            h('div', { class: 'card', style: 'max-width:560px' }, field('Organização', org), field('Projeto', project),
                h('button', { class: 'btn primary', onclick: async () => { resetIterations(); await save({ azureOrg: org.value, azureProject: project.value, iterationPath: '' }); } }, 'Salvar')));
        api.board('organizations').then((orgs) => {
            org.replaceChildren(h('option', { value: '' }, 'Selecione a organização'), ...orgs.map((o) => h('option', { value: o.url, selected: o.url === s.azureOrg }, o.name)));
            if (s.azureOrg) loadProjects(s.azureOrg);
        }).catch((error) => toast(error.message, 'error'));
    }
}
