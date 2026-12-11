import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HERO_FONTS, HERO_FONT_STYLESHEET } from '../lib/hero-fonts.js';
import { invitationFontStylesheets } from '../lib/invitation-local-fonts.js';
import { normalizeTemplateConfig } from '../lib/template-config.js';
import { composeHeroTextLayers } from '../lib/hero-text-binding.js';

const sample = "We're Getting Married";
const assets = path => readFileSync(new URL('../public' + path, import.meta.url));
for (const [id, name] of Object.entries({
  'water-brush': 'Water Brush', 'the-nautigal-regular': 'The Nautigal',
  'caveat-regular': 'Caveat', allison: 'Allison',
})) {
  test(name + ' uses one licensed local Regular face and retains its saved ID', () => {
    const matches = HERO_FONTS.filter(font => font.family.startsWith('"' + name + '"'));
    assert.equal(matches.length, 1);
    const [font] = matches;
    assert.equal(font.id, id);
    assert.equal(font.weight, 400);
    assert.ok(!HERO_FONT_STYLESHEET.includes(name.replaceAll(' ', '+')));
    const css = assets(font.latinCss).toString();
    assert.ok(css.includes("font-family: '" + name + "'"));
    assert.match(css, /font-weight: 400;/);
    assert.match(css, /unicode-range: U\+0000-00FF/);
    const files = [...css.matchAll(/url\((\/fonts\/[^)]+\.woff2)\)/g)];
    assert.equal(files.length, 1);
    assert.equal(assets(files[0][1]).toString('ascii', 0, 4), 'wOF2');
    assert.match(assets(font.latinCss.replace('font.css', 'LICENSE.txt')).toString(), /SIL OPEN FONT LICENSE/);
    const layer = { id: 'title', text: sample, fontId: id };
    const config = normalizeTemplateConfig({ hero: { textLayers: [layer] } });
    assert.equal(config.hero.textLayers[0].fontId, id);
    assert.deepEqual(invitationFontStylesheets({ hero: config.hero }), [font.latinCss]);
    const base = [{ ...layer, fontId: 'great-vibes' }];
    const saved = { heroLayerOverrides: { title: { fontId: id } } };
    const textLayers = composeHeroTextLayers(base, JSON.parse(JSON.stringify(saved)));
    assert.equal(textLayers[0].fontId, id);
    assert.equal(base[0].fontId, 'great-vibes');
    const intro = { enabled: true, text: sample, fontId: id };
    assert.deepEqual(invitationFontStylesheets({ hero: { textLayers, intro } }), [font.latinCss]);
  });
}

test('unused fonts stay unloaded while a bound name can supply text at render time', () => {
  const textLayers = [{ text: sample, visible: false, fontId: 'water-brush' },
    { text: sample, opacity: 0, fontId: 'allison' }, { text: '', fontId: 'the-nautigal-regular' }];
  assert.deepEqual(invitationFontStylesheets({ hero: { textLayers } }), []);
  textLayers.push({ text: '', binding: { type: 'name', target: 'groom' }, fontId: 'caveat-regular' });
  assert.deepEqual(invitationFontStylesheets({ hero: { textLayers } }), ['/fonts/caveat/font.css']);
});
