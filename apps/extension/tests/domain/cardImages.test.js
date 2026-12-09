import test from 'node:test';
import assert from 'node:assert/strict';
import { buildImagePayload, extractImageUrls, fitWithin, isFetchableImageUrl, resolveImageUrl } from '../../src/domain/cardImages.js';

test('extractImageUrls: pega src de varias aspas, decodifica &amp; e ignora data: e repetidas', () => {
    const html = '<p><img src="https://dev.azure.com/o/_apis/wit/attachments/1?fileName=a.png&amp;x=1"></p><img alt="x" src=\'/rel/b.png\'><img src="data:image/png;base64,AAAA"><img src="/rel/b.png">';
    assert.deepEqual(extractImageUrls(html, null, undefined), ['https://dev.azure.com/o/_apis/wit/attachments/1?fileName=a.png&x=1', '/rel/b.png']);
});

test('isFetchableImageUrl: mesma origem e hosts de Azure/Jira; recusa o resto', () => {
    const page = 'https://dev.azure.com/org/proj/_workitems/edit/1';
    assert.equal(isFetchableImageUrl('/org/_apis/wit/attachments/1', page), true);
    assert.equal(isFetchableImageUrl('https://org.visualstudio.com/x.png', page), true);
    assert.equal(isFetchableImageUrl('https://x.atlassian.net/a.png', page), true);
    assert.equal(isFetchableImageUrl('https://evil.example.com/a.png', page), false);
    assert.equal(isFetchableImageUrl('javascript:alert(1)', page), false);
    assert.equal(resolveImageUrl('/a.png', page), 'https://dev.azure.com/a.png');
});

test('fitWithin: reduz mantendo proporcao e nunca amplia', () => {
    assert.deepEqual(fitWithin(3200, 1600), { width: 1600, height: 800 });
    assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 });
});

test('buildImagePayload: so png/jpeg dentro do limite, ate 6', () => {
    const ok = { name: 'a', source: 'card', dataUrl: 'data:image/png;base64,AAAA' };
    const out = buildImagePayload([ok, { dataUrl: 'data:image/gif;base64,AA' }, { dataUrl: 'x' }, ...Array(10).fill(ok)]);
    assert.equal(out.length, 6);
    assert.deepEqual(out[0], ok);
});
