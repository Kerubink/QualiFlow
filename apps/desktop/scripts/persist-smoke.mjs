// Persistencia das configuracoes e dos segredos entre execucoes (sem cofre do SO, forca a chave local).
// Uso: electron scripts/persist-smoke.mjs <pasta> <escrever|ler>
import { app } from 'electron';
import fs from 'node:fs';

const [dir, phase] = process.argv.slice(-2);
fs.mkdirSync(dir, { recursive: true });
app.setPath('userData', dir);
if (process.env.QF_KEYRING === '1') app.commandLine.appendSwitch('password-store', 'gnome-libsecret');

app.whenReady().then(async () => {
    const { initStore, getSettings, getPublicSettings, updateSettings, secureStorageAvailable } = await import('../src/main/store.js');
    await initStore();
    let ok = true;
    const check = (name, cond) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${phase}: ${name}`); if (!cond) ok = false; };
    if (phase === 'escrever') {
        updateSettings({ azureOrg: 'https://dev.azure.com/org', azureProject: 'P', geminiKey: 'SEGREDO-GEMINI', azurePat: 'SEGREDO-PAT', copilotSessionToken: 'SEGREDO-SESSAO', usageCopilotLimit: 500 });
        const raw = fs.readFileSync(`${dir}/secrets.json`, 'utf8');
        check('arquivo de segredos nao tem texto puro', !raw.includes('SEGREDO'));
        console.log('cofre do SO em uso:', secureStorageAvailable());
        check('chave local com permissao 0600', secureStorageAvailable() || (fs.statSync(`${dir}/secrets.key`).mode & 0o777) === 0o600);
    } else {
        const s = getSettings();
        check('configuracoes persistem', s.azureOrg === 'https://dev.azure.com/org' && s.usageCopilotLimit === 500);
        check('segredos persistem ao reabrir', s.geminiKey === 'SEGREDO-GEMINI' && s.azurePat === 'SEGREDO-PAT' && s.copilotSessionToken === 'SEGREDO-SESSAO');
        check('renderer so ve se existem', getPublicSettings().has_geminiKey === true && !JSON.stringify(getPublicSettings()).includes('SEGREDO'));
        updateSettings({ geminiKey: '' });
    }
    app.exit(ok ? 0 : 1);
});
