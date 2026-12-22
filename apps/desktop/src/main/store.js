// Persistencia local do hub em userData. Segredos (chaves de IA e tokens de sessao) so vao ao disco
// cifrados com safeStorage; sem cofre do SO (ex.: Linux sem keyring) ficam apenas em memoria.
import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const SECRET_KEYS = ['geminiKey', 'groqKey', 'azureSessionToken', 'copilotSessionToken', 'jiraSessionToken', 'azurePat'];

export const DEFAULT_SETTINGS = {
    backendUrl: 'http://localhost:3000',
    selectedAi: 'gemini',
    geminiModel: '',
    groqModel: '',
    copilotModel: '',
    azureOrg: '',
    azureProject: '',
    iterationPath: '',
    azureUser: '',
    copilotUser: '',
    jiraUser: '',
    jiraDomain: '',
    jiraProjectKey: '',
    jiraTestIssueType: 'Task',
    notifyEnabled: false,
    bridgePort: 47615,
    // Contador de uso das IAs (estimativas; 0 = sem limite)
    usageCopilotLimit: 300,
    usageTokenLimit: 0,
    usageBudget: 0,
    usageCopilotPrice: 0.04,
    usageGeminiIn: 0,
    usageGeminiOut: 0,
    usageGroqIn: 0,
    usageGroqOut: 0,
    usageMultipliers: ''
};

const memorySecrets = {};
let cache = null;

const file = (name) => path.join(app.getPath('userData'), name);

function readJson(name, fallback) {
    try {
        return JSON.parse(fs.readFileSync(file(name), 'utf8'));
    } catch {
        return fallback;
    }
}

function writeJson(name, value) {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    const tmp = `${file(name)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file(name));
}

let secureOk = false;

export function secureStorageAvailable() {
    return secureOk;
}

async function detectSecureStorage() {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) return false;
    // Linux sem keyring cai em "basic_text": nao e protecao real.
    const backend = safeStorage.getSelectedStorageBackend?.();
    return backend !== 'basic_text' && backend !== 'unknown';
}

// Segredos: com cofre do SO (safeStorage) ficam la; sem cofre (ex.: Linux sem keyring) ficam cifrados com uma chave local
// (secrets.key, modo 0600, na mesma pasta). Isso impede ler os segredos por engano/copia do arquivo, mas NAO protege de
// alguem com acesso a sua conta de usuario (quem le o arquivo le a chave): so um cofre do SO oferece isso.
const KEY_FILE = 'secrets.key';

function localKey(create) {
    try {
        const key = fs.readFileSync(file(KEY_FILE));
        if (key.length === 32) return key;
    } catch {
        // sem chave ainda
    }
    if (!create) return null;
    const key = randomBytes(32);
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(file(KEY_FILE), key, { mode: 0o600 });
    return key;
}

const encLocal = (key, text) => {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
};

const decLocal = (key, item) => {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(item.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(item.tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(item.data, 'base64')), decipher.final()]).toString('utf8');
};

function loadSecrets() {
    const stored = readJson('secrets.json', {});
    const mode = stored.mode || 'keyring'; // formato antigo: so existia o cofre do SO
    const items = stored.items || (stored.mode ? {} : stored);
    const key = mode === 'local-key' ? localKey(false) : null;
    for (const [name, value] of Object.entries(items)) {
        if (!SECRET_KEYS.includes(name)) continue;
        try {
            if (mode === 'local-key') {
                if (key) memorySecrets[name] = decLocal(key, value);
            } else if (secureOk) {
                memorySecrets[name] = safeStorage.decryptString(Buffer.from(value, 'base64'));
            }
        } catch {
            // segredo ilegivel (ex.: cofre/chave trocado): descartado, o usuario entra de novo.
        }
    }
}

function saveSecrets() {
    const items = {};
    if (secureOk) {
        for (const [name, value] of Object.entries(memorySecrets)) if (value) items[name] = safeStorage.encryptString(value).toString('base64');
        return writeJson('secrets.json', { mode: 'keyring', items });
    }
    const key = localKey(true);
    for (const [name, value] of Object.entries(memorySecrets)) if (value) items[name] = encLocal(key, value);
    writeJson('secrets.json', { mode: 'local-key', items });
}

export async function initStore() {
    secureOk = await detectSecureStorage();
    cache = { ...DEFAULT_SETTINGS, ...readJson('settings.json', {}) };
    const previousMode = readJson('secrets.json', {}).mode;
    loadSecrets();
    // Havia segredos cifrados com a chave local e agora existe um cofre do SO: migra para ele e apaga a chave local.
    if (secureOk && previousMode === 'local-key' && Object.values(memorySecrets).some(Boolean)) {
        saveSecrets();
        try { fs.unlinkSync(file(KEY_FILE)); } catch { /* sem chave local */ }
    }
}

// Configuracoes completas (com segredos) para uso interno do processo principal.
export function getSettings() {
    return { ...cache, ...Object.fromEntries(SECRET_KEYS.map((k) => [k, memorySecrets[k] || ''])) };
}

// Versao enviada ao renderer: nunca expoe segredos, so se existem.
export function getPublicSettings() {
    const full = getSettings();
    const pub = { ...cache };
    for (const key of SECRET_KEYS) pub[`has_${key}`] = Boolean(full[key]);
    pub.has_azureAuth = Boolean(full.azureSessionToken || full.azurePat);
    pub.secureStorage = secureStorageAvailable();
    return pub;
}

export function updateSettings(patch) {
    const next = { ...cache };
    let secretsChanged = false;
    for (const [key, value] of Object.entries(patch || {})) {
        if (SECRET_KEYS.includes(key)) {
            memorySecrets[key] = String(value ?? '').trim();
            secretsChanged = true;
        } else if (key in DEFAULT_SETTINGS) {
            next[key] = typeof value === 'string' ? value.trim() : value;
        }
    }
    cache = next;
    writeJson('settings.json', cache);
    if (secretsChanged) saveSecrets();
}

// Colecoes locais (anotacoes, prompts proprios, rascunhos): JSON simples por chave.
const COLLECTIONS = new Set(['notes', 'customPrompts', 'dailyDraft', 'checklistRules', 'checklistState', 'testData', 'timeLog', 'activeTimer', 'capacity', 'pokerRounds', 'generatorDraft', 'inbox', 'usage']);

export function readCollection(name) {
    if (!COLLECTIONS.has(name)) throw new Error('Coleção desconhecida.');
    return readJson(`${name}.json`, null);
}

export function writeCollection(name, value) {
    if (!COLLECTIONS.has(name)) throw new Error('Coleção desconhecida.');
    writeJson(`${name}.json`, value);
}
