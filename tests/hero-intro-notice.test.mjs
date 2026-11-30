import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import test from 'node:test';
import { noticeDateInSeoul } from '../lib/invitation-notice.js';

test('notice suppression changes at Seoul midnight', () => {
  assert.equal(noticeDateInSeoul(new Date('2026-11-29T14:59:59Z')), '2026-11-29');
  assert.equal(noticeDateInSeoul(new Date('2026-11-29T15:00:00Z')), '2026-11-30');
});

test('published HERO and notice sequence in Chromium', {
  skip: !process.env.TEST_CHROME_PATH || !process.env.TEST_HERO_NOTICE_BUILD,
  timeout: 120000,
}, async () => {
  const { chromium } = await import('playwright-core');
  const presetId = '00000000-0000-4000-8000-000000000001';
  let noticeVersion = 1;
  const db = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const table = url.pathname.split('/').pop();
    const slug = url.searchParams.get('slug')?.slice(3) || 'both';
    const notice = { enabled: !['intro-only', 'neither'].includes(slug), title: '손님 안내',
      body: slug === 'empty-notice' ? '' : '주차 안내입니다.', version: noticeVersion };
    const intro = { enabled: !['notice-only', 'neither', 'legacy'].includes(slug),
      text: slug === 'empty-intro' ? ' ' : 'Our Wedding Day', fontId: 'great-vibes',
      writeDuration: 1.2, holdDuration: 0.5, fadeDuration: 0.8 };
    const settings = { heroPresetId: presetId, coverPhotoUrl: '/landing/dearday-seaside-hero-poster.webp',
      groom: '신랑', bride: '신부', ...(slug !== 'legacy' && { notice }) };
    const rows = table === 'events' ? [{ id: presetId, owner_id: presetId, status: 'published',
      kind: 'wedding', template_id: presetId, hero_preset_id: presetId, updated_at: '2026-11-01T00:00:00Z', settings }]
      : table === 'hero_presets' ? [{ id: presetId, config: { mode: 'frame', intro } }]
      : table === 'template_versions' ? [{ id: presetId, template_id: presetId, config: { hero: { mode: 'frame' } } }] : [];
    // Requests without a slug are issued separately for the selected preset.
    if (table === 'hero_presets') {
      const fixture = url.searchParams.get('fixture');
      rows[0].config.intro.enabled = !['notice-only', 'neither', 'legacy'].includes(fixture);
      if (fixture === 'empty-intro') rows[0].config.intro.text = ' ';
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(rows));
  });
  db.listen(0, '127.0.0.1');
  await once(db, 'listening');
  const dbOrigin = 'http://127.0.0.1:' + db.address().port;
  const port = Number(process.env.TEST_HERO_NOTICE_PORT || 43156);
  const base = 'http://127.0.0.1:' + port;
  const guard = `import { AsyncLocalStorage } from 'node:async_hooks';
    import { Server } from 'node:http';
    const scope = new AsyncLocalStorage();
    const emit = Server.prototype.emit;
    Server.prototype.emit = function (name, ...args) {
      return name === 'request' ? scope.run(args[0].url.split('/')[2]?.split('?')[0], () => emit.call(this, name, ...args)) : emit.call(this, name, ...args);
    };
    const request = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
      if (url.pathname.startsWith('/rest/v1/') || url.pathname.startsWith('/storage/v1/')) {
        if ((init?.method || 'GET') !== 'GET') throw new Error('Fixture only supports reads');
        url.searchParams.set('fixture', scope.getStore() || 'both');
        return request(${JSON.stringify(dbOrigin)} + url.pathname + url.search);
      }
      if (url.hostname !== '127.0.0.1') throw new Error('Outside fixture network');
      return request(input, init);
    };`;
  const server = spawn(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(guard),
    'node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)],
  { env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: dbOrigin, SUPABASE_SERVICE_ROLE_KEY: 'fixture-only' }, stdio: 'ignore' });
  let browser;
  const output = process.env.TEST_HERO_NOTICE_ARTIFACTS;
  try {
    let started = false;
    for (let tries = 0; tries < 80; tries++) {
      if (await fetch(base + '/').then(r => r.ok).catch(() => false)) { started = true; break; }
      await new Promise(r => setTimeout(r, 250));
    }
    assert.ok(started, 'Production fixture server started');
    if (output) await mkdir(output, { recursive: true });
    browser = await chromium.launch({ executablePath: process.env.TEST_CHROME_PATH, headless: true });
    const errors = [];
    const introSelector = '.classic-hero > .dd-hero-intro';
    const overlaySelector = '.dd-notice-overlay';
    const triggerSelector = '.dd-notice-trigger';
    const pageFor = async (width, label, reducedMotion = 'no-preference') => {
      const page = await browser.newPage({ viewport: { width, height: 850 }, reducedMotion,
        ...(label && { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 ' + label }) });
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
      return page;
    };
    const phase = (page, value) => page.locator(introSelector + '[data-intro-phase=' + value + ']').waitFor({ state: 'attached' });
    const shot = (page, label) => output && page.screenshot({ path: resolve(output, label + '.png') });
    const assertCoverConcealed = async page => {
      const state = await page.locator(introSelector).evaluate(node => {
        const css = getComputedStyle(node);
        const hero = node.parentElement.getBoundingClientRect();
        const intro = node.getBoundingClientRect();
        return { opacity: css.opacity, visibility: css.visibility, opaque: css.backgroundColor.startsWith('rgb('),
          coversHero: intro.left <= hero.left + 1 && intro.top <= hero.top + 1 &&
            intro.right >= hero.right - 1 && intro.bottom >= hero.bottom - 1 };
      });
      assert.deepEqual(state, { opacity: '1', visibility: 'visible', opaque: true, coversHero: true });
    };
    for (const [width, label] of [[320, 'KAKAOTALK'], [360, 'NAVER(inapp)'], [390, 'KAKAOTALK'], [430, 'NAVER(inapp)'], [1280, '']]) {
      const page = await pageFor(width, label);
      let release;
      const gate = new Promise(r => { release = r; });
      if (width === 390) await page.route('**/_next/static/**/*.js', async route => { await gate; await route.continue(); });
      const open = page.goto(base + '/invite/both', { waitUntil: 'commit' });
      assert.equal((await open).status(), 200);
      if (width === 390) {
        try {
          await phase(page, 'preparing');
          await page.waitForFunction(() => getComputedStyle(document.querySelector('.dd-hero-intro')).position === 'absolute');
          await assertCoverConcealed(page);
          assert.equal(await page.locator(overlaySelector + ',' + triggerSelector).count(), 0);
          await shot(page, '01-before-hydration');
        } finally { release(); }
      }
      await phase(page, 'writing');
      assert.equal(await page.locator(overlaySelector + ',' + triggerSelector).count(), 0);
      await assertCoverConcealed(page);
      await page.locator('.dd-hero-intro-line').first().evaluate(node => node.dispatchEvent(new AnimationEvent('animationend', {
        animationName: 'dd-hero-intro-exit', bubbles: true,
      })));
      assert.equal(await page.locator(introSelector).getAttribute('data-intro-phase'), 'writing');
      if (width === 390) { await page.setViewportSize({ width: 430, height: 780 }); await shot(page, '02-writing'); }
      await phase(page, 'fading');
      assert.equal(await page.locator(overlaySelector + ',' + triggerSelector).count(), 0);
      await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('.dd-hero-intro')).opacity) < 1);
      if (width === 390) await shot(page, '03-fading');
      await page.locator(overlaySelector).waitFor();
      await phase(page, 'complete');
      if (width === 390) await shot(page, '04-notice');
      await page.getByLabel('오늘 하루 보지 않기').check();
      await page.getByRole('button', { name: '공지사항 닫기' }).click();
      if (width === 390) await shot(page, '05-closed');
      await page.locator(triggerSelector).click();
      if (width === 390) await shot(page, '06-reopened');
      await page.getByRole('button', { name: '닫기', exact: true }).click();
      await phase(page, 'complete');
      await page.locator(introSelector).evaluate(node => node.dispatchEvent(new AnimationEvent('animationend', {
        animationName: 'dd-hero-intro-exit', bubbles: true,
      })));
      assert.equal(await page.locator(overlaySelector).count(), 0);
      if (width === 390) {
        await page.unroute('**/_next/static/**/*.js');
        await page.reload();
        await phase(page, 'complete');
        await page.locator(triggerSelector).waitFor();
        assert.equal(await page.locator(overlaySelector).count(), 0);
        await page.evaluate(() => localStorage.setItem('dearday-notice:both:1', '2026-01-01'));
        await page.reload();
        await page.locator(overlaySelector).waitFor();
        await page.getByLabel('오늘 하루 보지 않기').check();
        await page.getByRole('button', { name: '공지사항 닫기' }).click();
        noticeVersion = 2;
        await page.reload();
        await page.locator(overlaySelector).waitFor();
      }
      await page.close();
    }
    for (const [slug, hasIntro, hasNotice] of [['intro-only', true, false], ['notice-only', false, true],
      ['neither', false, false], ['empty-notice', true, false], ['empty-intro', false, true], ['legacy', false, false]]) {
      const page = await pageFor(390);
      await page.goto(base + '/invite/' + slug);
      if (hasIntro) await phase(page, 'complete');
      else assert.equal(await page.locator(introSelector).count(), 0, slug);
      if (hasNotice) await page.locator(overlaySelector).waitFor();
      else assert.equal(await page.locator(overlaySelector + ',' + triggerSelector).count(), 0, slug);
      await page.close();
    }
    for (const condition of ['reduced-motion', 'font-rejection', 'animation-cancel', 'animation-missing']) {
      const page = await pageFor(390, '', condition === 'reduced-motion' ? 'reduce' : 'no-preference');
      if (condition === 'font-rejection') await page.addInitScript(() => {
        document.fonts.load = () => Promise.reject(new Error('fixture font failure'));
      });
      if (condition === 'animation-missing') await page.addInitScript(() => {
        document.addEventListener('DOMContentLoaded', () => {
          const style = document.createElement('style');
          style.textContent = '.dd-hero-intro{animation:none!important}';
          document.head.append(style);
        });
      });
      await page.goto(base + '/invite/both');
      if (condition === 'animation-cancel') {
        await phase(page, 'writing');
        await page.locator(introSelector).evaluate(node => node.getAnimations().forEach(animation => animation.cancel()));
      }
      await page.locator(overlaySelector).waitFor();
      await phase(page, 'complete');
      await page.close();
    }
    const image = '/landing/dearday-seaside-hero-poster.webp';
    const hero = { mode: 'frame', intro: { enabled: true, text: 'Our Wedding Day',
      writeDuration: 1.2, holdDuration: 0.5, fadeDuration: 0.8 } };
    const item = { id: presetId, name: 'Fixture', category: 'wedding', template_key: 'fixture', price: 0,
      body_template_id: presetId, hero_preset_id: presetId,
      sample_content: { notice_enabled: true, notice_title: '손님 안내', notice_body: '주차 안내입니다.', hero_image_url: image } };
    const mockSession = async page => {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      assert.ok(url, 'Provide the public Supabase URL used at build time to derive the local mock session key');
      const key = 'sb-' + new URL(url).hostname.split('.')[0] + '-auth-token';
      await page.addInitScript(({ key, presetId }) => localStorage.setItem(key, JSON.stringify({
        access_token: 'fixture-only', refresh_token: 'fixture-only', token_type: 'bearer',
        expires_at: 9999999999, user: { id: presetId, email: 'fixture@example.test' },
      })), { key, presetId });
    };
    const assertManualNotice = async (page, device, trigger, condition) => {
      const intro = device.locator(introSelector);
      if (condition === 'normal' || condition === 'animation-cancel') {
        await device.locator(introSelector + '[data-intro-phase=writing]').waitFor({ state: 'attached' });
        assert.equal(await trigger.count(), 0);
      }
      if (condition === 'animation-cancel') {
        await intro.evaluate(node => node.getAnimations().forEach(animation => animation.cancel()));
      }
      await trigger.waitFor({ state: 'attached' });
      await device.locator(introSelector + '[data-intro-phase=complete]').waitFor({ state: 'attached' });
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      assert.equal(await page.locator(overlaySelector).count(), 0, condition + ': notice must not auto-open');
      await trigger.evaluate(node => node.scrollIntoView({ block: 'center' }));
      await trigger.click();
      await page.locator(overlaySelector).waitFor();
      await page.getByRole('button', { name: '공지사항 닫기' }).click();
      await page.locator(overlaySelector).waitFor({ state: 'detached' });
      assert.equal(await intro.getAttribute('data-intro-phase'), 'complete');
    };
    for (const condition of ['normal', 'reduced-motion', 'font-rejection', 'animation-missing', 'animation-cancel']) {
      for (const surface of ['collection', 'admin']) {
        const page = await pageFor(surface === 'admin' ? 1280 : 390, '', condition === 'reduced-motion' ? 'reduce' : 'no-preference');
        if (condition === 'font-rejection') await page.addInitScript(() => {
          document.fonts.load = () => Promise.reject(new Error('fixture font failure'));
        });
        if (condition === 'animation-missing') await page.addInitScript(() => {
          document.addEventListener('DOMContentLoaded', () => {
            const style = document.createElement('style');
            style.textContent = '.dd-hero-intro{animation:none!important}';
            document.head.append(style);
          });
        });
        if (surface === 'collection') {
          await page.route('**/api/templates/collection/fixture', route => route.fulfill({ json: {
            item, templateConfig: { hero }, templateAssets: { heroPhotoUrl: image },
          } }));
          await page.route('**/api/event-types', route => route.fulfill({ json: { types: [] } }));
          await page.goto(base + '/templates/fixture');
          await assertManualNotice(page, page.locator('main'), page.locator(triggerSelector), condition);
        } else {
          await mockSession(page);
          const choice = { id: presetId, name: 'Fixture', event_kind: 'wedding' };
          const responses = {
            '/api/admin/completed-templates': { items: [item], heroes: [choice], bodies: [choice] },
            '/api/admin/event-types': { types: [] },
            '/api/admin/completed-template-sample-defaults': { sample_content: {} },
            '/api/admin/templates/versions': { draft: { hero } },
            '/api/admin/templates/assets': { assets: [] },
            '/api/admin/hero-presets': { presets: [{ ...choice, config: hero }] },
            '/api/admin/hero-presets/assets': { assets: [] },
            '/api/admin/hero-decoration-library': { assets: [] },
          };
          await page.route('**/api/admin/**', route => route.fulfill({ json: responses[new URL(route.request().url()).pathname] || {} }));
          await page.goto(base + '/admin/completed-templates');
          await page.getByRole('button', { name: '수정', exact: true }).click();
          const live = page.locator('.admin-draft-preview-scroll');
          await assertManualNotice(page, live, live.locator(triggerSelector), condition);
          await page.getByRole('button', { name: '전체 미리보기 열기' }).click();
          const full = page.locator('.admin-draft-full-preview');
          await assertManualNotice(page, full, full.locator(triggerSelector), condition);
        }
        await page.close();
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.kill();
    db.close();
  }
});
