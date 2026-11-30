import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';

test('editor photo pickers follow persisted photos and the active upload', {
  skip: !process.env.TEST_CHROME_PATH || !process.env.TEST_PHOTO_PICKER_BUILD,
  timeout: 120000,
}, async () => {
  const { chromium } = await import('playwright-core');
  const host = '127.0.0.1';
  const port = 43158;
  const base = 'http://' + host + ':' + port;
  const authKey = 'sb-' + new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname.split('.')[0] + '-auth-token';
  const guard = `const send = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
      if (url.hostname !== '127.0.0.1') throw new Error('External fixture request blocked');
      return send(input, init);
    };`;
  const server = spawn(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(guard),
    'node_modules/next/dist/bin/next', 'start', '-H', host, '-p', String(port)], {
    env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:55453',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'fixture', SUPABASE_SERVICE_ROLE_KEY: 'fixture' }, stdio: 'ignore',
  });
  let browser;
  const output = process.env.TEST_PHOTO_PICKER_ARTIFACTS;
  try {
    let started = false;
    for (let attempt = 0; attempt < 80; attempt++) {
      if (await fetch(base + '/').then(r => r.ok).catch(() => false)) { started = true; break; }
      await new Promise(done => setTimeout(done, 250));
    }
    assert.ok(started);
    if (output) await mkdir(output, { recursive: true });
    browser = await chromium.launch({ executablePath: process.env.TEST_CHROME_PATH, headless: true });
    const fixture = await readFile('public/landing/dearday-seaside-hero-poster.webp');
    const file = { name: 'fixture.webp', mimeType: 'image/webp', buffer: fixture };
    const id = '10000000-0000-4000-8000-000000000001';
    const heroId = '10000000-0000-4000-8000-000000000002';
    const user = '10000000-0000-4000-8000-000000000003';
    const entry = '10000000-0000-4000-8000-000000000004';
    const asset = '/landing/dearday-seaside-hero-poster.webp';
    const errors = [];
    const expand = locator => locator.evaluate(input => {
      for (let detail = input.closest('details'); detail; detail = detail.parentElement.closest('details')) detail.open = true;
    });
    const shot = async (locator, name) => { if (output) await locator.screenshot({ path: resolve(output, name + '.png') }); };
    const waitText = (picker, text) => picker.getByRole('status').getByText(text, { exact: false }).waitFor();
    const open = async (width, { eventKind = 'wedding', slots = false, published = false, count = 0, ua = '' } = {}) => {
      const page = await browser.newPage({ viewport: {width, height: 900},
        ...(ua && { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 ' + ua }) });
      page.setDefaultTimeout(8500);
      page.on('pageerror', error => errors.push(error.message));
      const cfg = slots
        ? { mode: 'photo', photoLayers: ['one','two'].map((id, index) => ({ id, x: 50, y: 25 + index * 50, width: 60, height: 40 })) }
        : { mode: 'frame', photoFrame: { x: 50, y: 50, width: 90, height: 80 } };
      let settings = { eventKind, templateId: id, heroPresetId: heroId, groom: '신랑', bride: '신부', date: '2100-01-01',
        coupleIntro: { enabled: true, groom: {}, bride: {} },
        loveStory: { enabled: true, items: [{ id: entry, title: '첫 만남' }] }, parentsIntroEnabled: true, timelineEnabled: true,
        timelineItems: [{ id: entry, text: '첫 생일' }],
        ...(published && { coverPhotoUrl: asset }) };
      let photos = Array.from({ length: count }, (_, index) => ({ id: 'photo-' + index, url: asset, hash: 'hash-' + index, thumbnailUrl: asset }));
      const reservations = new Map();
      const state = { attempts: 0, fail: false, release: null, wait: null };
      await page.addInitScript(({ authKey, user }) => localStorage.setItem(authKey, JSON.stringify({
        access_token: 'fixture', refresh_token: 'fixture', token_type: 'bearer', expires_at: 9999999999, user: { id: user, email: 'fixture@example.test' },
      })), { authKey, user });
      await page.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== base) return route.abort();
        const json = (body, status = 200) => route.fulfill({ json: body, status });
        if (url.pathname === '/api/events') {
          if (request.method() === 'POST') {
            settings = request.postDataJSON().invitation;
            return json({ slug: 'fixture', status: published ? 'published' : 'draft' });
          }
          return json({ event: { id, slug: 'fixture', kind: eventKind, status: published ? 'published' : 'draft',
            template_id: id, hero_preset_id: heroId, settings }, gallery: [], templateConfig: { hero: cfg }, templateAssets: {} });
        }
        if (url.pathname === '/api/consent') return json({ agreed: true });
        if (url.pathname === '/api/hero-presets') return json({ presets: [{ id: heroId, name: 'Fixture', event_kind: eventKind, config: cfg }] });
        if (url.pathname === '/api/photos') {
          state.attempts++;
          if (state.wait) await state.wait;
          return state.fail ? json({ error: '테스트 업로드 오류' }, 500) : json({ url: asset + '?upload=' + state.attempts });
        }
        if (url.pathname === '/api/gallery/thumbnail') return json({});
        if (url.pathname === '/api/gallery') {
          const photoId = url.searchParams.get('id');
          if (request.method() === 'POST') {
            const rows = request.postDataJSON().hashes.map(hash => ({ id: 'new-' + hash, hash, state: 'reserved' }));
            rows.forEach(row => reservations.set(row.id, row));
            return json({ reservations: rows });
          }
          if (request.method() === 'PUT') {
            if (state.fail) return json({ error: '테스트 업로드 오류' }, 500);
            const duplicate = photos.some(photo => photo.id === photoId);
            if (!duplicate) photos.push({ ...reservations.get(photoId), url: asset, thumbnailUrl: asset });
            return json({ duplicate });
          }
          if (request.method() === 'DELETE') photos = photos.filter(photo => photo.id !== photoId);
          return json({ photos, pendingCount: 0 });
        }
        if (url.pathname.startsWith('/api/')) return json({ items: [], photos: [], types: [], presets: [], assets: [] });
        return route.continue();
      });
      await page.goto(base + '/create?slug=fixture');
      return { page, state };
    };
    const pickerFor = async (page, label) => {
      const input = page.locator('.dd-photo-file-control input').and(page.getByLabel(label, { exact: true })).first();
      await input.waitFor({ state: 'attached' });
      await expand(input);
      return { input, picker: input.locator('xpath=../..') };
    };
    for (const [width, ua] of [[320, 'KAKAOTALK'], [360, 'NAVER(inapp)'], [390, 'KAKAOTALK'], [430, 'NAVER(inapp)'], [1280, '']]) {
      const { page, state } = await open(width, { ua });
      const { input, picker } = await pickerFor(page, '대표사진');
      await waitText(picker, '등록된 사진 없음');
      assert.equal(await input.evaluate(node => getComputedStyle(node).opacity), '0');
      assert.ok(await picker.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
      await shot(picker, width + '-cover-empty');
      await input.focus();
      const chosen = page.waitForEvent('filechooser');
      if (width === 1280) await input.press('Enter');
      else await input.click();
      const chooser = await chosen;
      assert.equal(chooser.isMultiple(), false);
      await chooser.setFiles([]);
      await waitText(picker, '등록된 사진 없음');
      state.wait = new Promise(done => { state.release = done; });
      await input.setInputFiles(file);
      await waitText(picker, '사진 처리 중');
      assert.ok(await input.isDisabled());
      assert.equal(await page.locator('.dd-photo-file-action').getByText('업로드 중…', { exact: true }).count(), 1);
      state.release();
      await waitText(picker, '사진 등록 완료');
      await shot(picker, width + '-cover-ready');
      assert.equal(await input.inputValue(), '');
      if ([390, 1280].includes(width)) {
        state.fail = true;
        await input.setInputFiles(file);
        await page.locator('.photo-editor .photo-notice').getByText('테스트 업로드 오류').waitFor();
        await waitText(picker, '사진 등록 완료');
        assert.ok((await page.locator('.photo-editor .photo-selection img').getAttribute('src')).includes('upload=1'));
        state.fail = false;
        await input.setInputFiles(file);
        await page.locator('.photo-editor .photo-selection img[src*="upload=3"]').waitFor();
        if (width === 1280) {
          const saved = page.waitForResponse(response => new URL(response.url()).pathname === '/api/events'
            && response.request().method() === 'POST' && response.ok());
          await page.locator('.dd-header-save').evaluate(button => button.click());
          await saved;
          await page.reload();
          await expand(input);
          await waitText(picker, '사진 등록 완료');
          await page.locator('.photo-editor .photo-selection img[src*="upload=3"]').waitFor();
        }
        await page.locator('.photo-editor .photo-selection').getByRole('button', { name: '사진 삭제' }).click();
        await waitText(picker, '등록된 사진 없음');
      }
      await page.close();
    }
    const wedding = await open(1280, { slots: true });
    for (const label of ['사진 1', '사진 2', '신랑 사진', '신부 사진', '이야기 1 사진']) {
      const { input, picker } = await pickerFor(wedding.page, label);
      await waitText(picker, '등록된 사진 없음');
      await input.setInputFiles(file);
      await waitText(picker, '사진 등록 완료');
      await shot(picker, 'wedding-' + label);
      if (label === '이야기 1 사진') {
        wedding.state.fail = true;
        await input.setInputFiles(file);
        await picker.getByRole('alert').getByText('테스트 업로드 오류').waitFor();
        await waitText(picker, '사진 등록 완료');
        wedding.state.fail = false;
      }
    }
    await wedding.page.close();

    const birthday = await open(390, { eventKind: 'first_birthday' });
    for (const label of ['아빠 사진', '엄마 사진', '성장 기록 1 사진']) {
      const { input, picker } = await pickerFor(birthday.page, label);
      await waitText(picker, '등록된 사진 없음');
      await input.setInputFiles(file);
      await waitText(picker, '사진 등록 완료');
      await shot(picker, 'birthday-' + label);
    }
    await birthday.page.close();

    const gallery = await open(390);
    const { input, picker } = await pickerFor(gallery.page, '갤러리 사진 추가');
    await waitText(picker, '0 / 20장 등록');
    await shot(picker, 'gallery-empty');
    assert.ok(await input.evaluate(node => node.multiple));
    gallery.state.fail = true;
    await input.setInputFiles([file, file]);
    await gallery.page.getByText('등록하지 못한 사진').waitFor();
    await waitText(picker, '0 / 20장 등록');
    gallery.state.fail = false;
    await input.setInputFiles([file, file]);
    await waitText(picker, '1 / 20장 등록');
    await shot(picker, 'gallery-ready');
    await gallery.page.getByRole('button', { name: '1번 사진 삭제' }).click();
    await waitText(picker, '0 / 20장 등록');
    await gallery.page.close();

    const full = await open(1280, { count: 20, published: true });
    const limited = await pickerFor(full.page, '갤러리 사진 추가');
    await waitText(limited.picker, '20 / 20장 등록');
    assert.ok(await limited.input.isDisabled());
    await shot(limited.picker, 'gallery-limit');
    const existing = await pickerFor(full.page, '대표사진');
    await waitText(existing.picker, '사진 등록 완료');
    await full.page.close();
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.kill();
  }
});
