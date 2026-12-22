// Regras puras da ponte com o QualiFlow Hub (app desktop). Protocolo v1: ver docs/BRIDGE.md. Sem chrome.*/fetch.

export const HUB_DEFAULT_URL = 'http://127.0.0.1:47615';

// Chaves do Hub <-> chaves da extensao. So configuracoes NAO secretas: chaves de IA e tokens de sessao nunca cruzam a ponte.
// Segredos que a extensao ENVIA ao Hub (chaves de IA, PAT e sessoes de login): o Hub nunca os devolve.
export const HUB_SECRET_KEYS = Object.freeze(['geminiKey', 'groqKey', 'azurePat', 'azureSessionToken', 'copilotSessionToken', 'jiraSessionToken']);

export const HUB_SETTING_MAP = Object.freeze({
    backendUrl: 'copilotBackendUrl',
    selectedAi: 'selectedAi',
    geminiModel: 'geminiModel',
    groqModel: 'groqModel',
    copilotModel: 'copilotModel',
    azureOrg: 'azureOrg',
    azureProject: 'azureProject',
    jiraDomain: 'jiraDomain',
    jiraProjectKey: 'jiraProjectKey'
});

const BOARD_HOSTS = [/^dev\.azure\.com$/, /\.visualstudio\.com$/, /\.atlassian\.net$/];

// O token do Hub so pode ser enviado a esta maquina: qualquer host que nao seja loopback cai no padrao.
export function normalizeHubUrl(raw) {
    try {
        const url = new URL(String(raw || '').trim() || HUB_DEFAULT_URL);
        const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
        if (url.protocol !== 'http:' || !loopback) return HUB_DEFAULT_URL;
        return `http://${url.hostname}:${url.port || '47615'}`;
    } catch {
        return HUB_DEFAULT_URL;
    }
}

// Codigo de pareamento: 8 digitos (aceita espacos/hifens).
export function parsePairCode(raw) {
    const digits = String(raw ?? '').replace(/[\s-]/g, '');
    return /^\d{8}$/.test(digits) ? digits : null;
}

export function isOpenableUrl(url) {
    try {
        const u = new URL(String(url));
        return u.protocol === 'https:' && BOARD_HOSTS.some((re) => re.test(u.hostname));
    } catch {
        return false;
    }
}

const clip = (v, n) => String(v ?? '').slice(0, n);

export function buildCardPayload(card, provider = 'azure') {
    if (!card?.id) throw new Error('Abra um card antes de enviar ao Hub.');
    return {
        type: 'card',
        card: {
            id: clip(card.id, 40), title: clip(card.title, 300), type: clip(card.type, 60), url: clip(card.url, 500), provider: provider === 'jira' ? 'jira' : 'azure',
            description: clip(card.description, 12000), acceptance_criteria: clip(card.acceptance_criteria, 12000), tags: clip(card.tags, 300),
            areaPath: clip(card.areaPath, 300), iterationPath: clip(card.iterationPath, 300), projectKey: clip(card.projectKey, 40),
            existing_tests: (Array.isArray(card.existing_tests) ? card.existing_tests : []).slice(0, 100).map((t) => ({ id: clip(t?.id, 40), title: clip(t?.title, 300) }))
        }
    };
}

export function buildFailuresPayload(workItem, failures) {
    const list = (Array.isArray(failures) ? failures : []).slice(0, 30);
    if (!list.length) throw new Error('Nenhuma falha para enviar.');
    return { type: 'failures', workItem: { id: clip(workItem?.id, 40), title: clip(workItem?.title, 300) }, failures: list };
}

// Configuracoes da extensao -> formato do Hub.
export function toHubSettings(settings) {
    const out = {};
    for (const [hubKey, extKey] of Object.entries(HUB_SETTING_MAP)) {
        if (typeof settings?.[extKey] === 'string' && settings[extKey].trim()) out[hubKey] = settings[extKey].trim();
    }
    for (const key of HUB_SECRET_KEYS) {
        if (typeof settings?.[key] === 'string' && settings[key].trim()) out[key] = settings[key].trim();
    }
    return out;
}

// Configuracoes vindas do Hub -> chaves da extensao (valida o que entra no storage).
export function fromHubSettings(hubSettings) {
    const out = {};
    for (const [hubKey, extKey] of Object.entries(HUB_SETTING_MAP)) {
        const v = hubSettings?.[hubKey];
        if (typeof v !== 'string' || !v.trim()) continue;
        if (hubKey === 'backendUrl' && !/^https?:\/\/\S+$/i.test(v.trim())) continue;
        if (hubKey === 'selectedAi' && !['gemini', 'groq', 'copilot'].includes(v.trim())) continue;
        out[extKey] = v.trim().slice(0, 500);
    }
    return out;
}

// So comandos conhecidos e com URL de board https viram acao.
export function actionableCommands(commands) {
    return (Array.isArray(commands) ? commands : []).filter((c) => c?.type === 'open-url' && isOpenableUrl(c.url));
}
