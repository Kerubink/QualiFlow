// Print falso de um sistema (dados sensiveis incluidos) usado pelo playground no lugar do captureVisibleTab.

export function mockScreenshot() {
    const c = document.createElement('canvas');
    c.width = 1280; c.height = 720;
    const x = c.getContext('2d');
    x.fillStyle = '#eef1f6'; x.fillRect(0, 0, 1280, 720);
    x.fillStyle = '#1f3a5f'; x.fillRect(0, 0, 1280, 64);
    x.fillStyle = '#fff'; x.font = '600 22px sans-serif'; x.fillText('Sistema Fictício - Cadastro de clientes', 24, 40);
    x.fillStyle = '#fff'; x.fillRect(160, 120, 960, 480);
    x.strokeStyle = '#d5dbe5'; x.strokeRect(160, 120, 960, 480);
    x.fillStyle = '#111'; x.font = '600 20px sans-serif'; x.fillText('Dados do cliente', 190, 165);
    x.font = '16px sans-serif';
    [['Nome', 'Maria Souza Lima'], ['CPF', '123.456.789-09'], ['Cartão', '4111 1111 1111 1111'], ['E-mail', 'maria.lima@empresa.com'], ['Telefone', '(11) 98765-4321']]
        .forEach(([k, v], i) => {
            x.fillStyle = '#667'; x.fillText(k, 190, 215 + i * 52);
            x.fillStyle = '#111'; x.fillRect(300, 195 + i * 52, 420, 32); x.fillStyle = '#fff'; x.fillRect(301, 196 + i * 52, 418, 30);
            x.fillStyle = '#111'; x.fillText(v, 312, 217 + i * 52);
        });
    x.fillStyle = '#fdecea'; x.fillRect(190, 480, 900, 56);
    x.fillStyle = '#b3261e'; x.fillRect(190, 480, 6, 56);
    x.font = '600 16px sans-serif'; x.fillText('Erro 500: não foi possível salvar o cliente. Tente novamente.', 212, 514);
    return c.toDataURL('image/png');
}

