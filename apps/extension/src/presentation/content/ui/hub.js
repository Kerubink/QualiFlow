// Aba "QualiFlow Hub" do painel de configuracoes: pareamento e sincronizacao com o app desktop.
import { sendRuntimeMessage } from '../shared/runtime.js';
import { RuntimeActions } from '../../../contracts/runtimeActions.js';
import { setStatusTone } from './status.js';

const $ = (id) => document.getElementById(id);

function call(payload, done) {
    sendRuntimeMessage(payload, (response) => done(response?.success ? response : null, response?.error || 'Falha na operação com o Hub.'));
}

function say(text, tone = 'muted') {
    const el = $('ui-hub-status');
    if (!el) return;
    el.textContent = text;
    setStatusTone(el, tone);
}

export function refreshHubStatus() {
    call({ action: RuntimeActions.HUB_STATUS }, (response, error) => {
        if (!response) return say(error, 'error');
        const { status } = response;
        if (!$('ui-hub-url').value) $('ui-hub-url').value = status.url;
        if (!status.reachable) say(`Hub não encontrado (${status.url}). Abra o aplicativo QualiFlow Hub.${status.paired ? ' (Pareamento salvo.)' : ''}`, 'warning');
        else if (status.paired) say(`Conectado ao Hub ${status.version}.`, 'success');
        else say(`Hub ${status.version} encontrado, mas esta extensão ainda não está pareada.`, 'warning');
    });
}

function act(payload, okText) {
    call(payload, (response, error) => {
        if (!response) say(error, 'error');
        else { refreshHubStatus(); say(okText(response), 'success'); }
    });
}

// Chamada sempre que o painel de configuracoes abre; atribuir onclick mantem a ligacao idempotente.
export function setupHubPane() {
    if (!$('ui-hub-pair')) return;
    $('ui-hub-pair').onclick = () => {
        const code = $('ui-hub-code').value;
        call({ action: RuntimeActions.HUB_PAIR, code, url: $('ui-hub-url').value }, (response, error) => {
            if (!response) return say(error, 'error');
            $('ui-hub-code').value = '';
            refreshHubStatus();
            say(`Pareado com o Hub. ${response.synced?.length ? `${response.synced.length} configurações enviadas (inclui chaves e login).` : 'Use "Enviar ao Hub" para levar as configurações.'}`, 'success');
        });
    };
    $('ui-hub-unpair').onclick = () => act({ action: RuntimeActions.HUB_UNPAIR }, () => 'Pareamento removido.');
    $('ui-hub-refresh').onclick = refreshHubStatus;
    $('ui-hub-pull').onclick = () => act({ action: RuntimeActions.HUB_PULL_SETTINGS }, (r) => (r.applied.length ? `Importado: ${r.applied.join(', ')}. Reabra as configurações para ver os valores.` : 'O Hub não tem configurações para importar.'));
    $('ui-hub-push').onclick = () => act({ action: RuntimeActions.HUB_PUSH_SETTINGS }, (r) => `Enviado ao Hub: ${r.applied.join(', ') || 'nada novo'} (inclui chaves e login).`);
    refreshHubStatus();
}
