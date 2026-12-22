// Aba "QualiFlow Hub" da pagina de opcoes: pareamento e sincronizacao com o app desktop.
import { RuntimeActions } from '../../contracts/runtimeActions.js';
import { requestOrReject, getStorage } from './messaging.js';
import { showStatus } from './ui.js';

const $ = (id) => document.getElementById(id);

async function refreshStatus() {
    const text = $('hub-status-text');
    try {
        const { status } = await requestOrReject({ action: RuntimeActions.HUB_STATUS }, 'Falha ao consultar o Hub.');
        $('hub-url').value = status.url;
        if (!status.reachable) text.textContent = `Hub não encontrado (${status.url}). Abra o aplicativo QualiFlow Hub.${status.paired ? ' (Pareamento salvo nesta extensão.)' : ''}`;
        else text.textContent = status.paired ? `Conectado ao Hub ${status.version}.` : `Hub ${status.version} encontrado, mas esta extensão ainda não está pareada.`;
    } catch (error) {
        text.textContent = error.message;
    }
}

async function run(action, extra, okMessage) {
    try {
        const response = await requestOrReject({ action, ...extra }, 'Falha na operação com o Hub.');
        showStatus(okMessage(response), 'success');
    } catch (error) {
        showStatus(error.message, 'error');
    }
    refreshStatus();
}

export function setupHubTab() {
    if (!$('hub')) return;
    getStorage(['hubUrl'], (data) => { if (data.hubUrl) $('hub-url').value = data.hubUrl; });
    $('hub-pair-btn').addEventListener('click', async () => {
        await run(RuntimeActions.HUB_PAIR, { code: $('hub-code').value, url: $('hub-url').value }, (r) => `Pareado com o Hub. ${r.synced?.length ? `${r.synced.length} configurações enviadas (inclui chaves e login).` : 'Use "Enviar ao Hub" para levar as configurações.'}`);
        $('hub-code').value = '';
    });
    $('hub-unpair-btn').addEventListener('click', () => run(RuntimeActions.HUB_UNPAIR, {}, () => 'Pareamento removido.'));
    $('hub-refresh-btn').addEventListener('click', refreshStatus);
    $('hub-pull-btn').addEventListener('click', () => run(RuntimeActions.HUB_PULL_SETTINGS, {}, (r) => (r.applied.length ? `Importado: ${r.applied.join(', ')}. Recarregue esta página para ver os valores.` : 'O Hub não tem configurações para importar.')));
    $('hub-push-btn').addEventListener('click', () => run(RuntimeActions.HUB_PUSH_SETTINGS, {}, (r) => `Enviado ao Hub: ${r.applied.join(', ') || 'nada novo'} (inclui chaves e login).`));
    refreshStatus();
}
