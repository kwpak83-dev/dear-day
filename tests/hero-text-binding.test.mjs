import assert from 'node:assert/strict';
import test from 'node:test';
import { composeHeroTextLayers, editHeroEnglishName, formatHeroSchedule, heroEnglishRoles, heroFieldsFor, heroScheduleFormats, heroScheduleGroups, mergeHeroEnglishNames,
  normalizeHeroBinding, normalizeHeroBoundOverrides, resolveHeroText } from '../lib/hero-text-binding.js';
import { mergeCompletedTemplateSamples, sampleContentToInvitation } from '../lib/completed-template-sample.js';
import { EVENT_KIND_OPTIONS } from '../lib/event-config.js';

const layer = (target, options = {}) => ({
  id: 'layer-1', text: 'DEMO', source: 'name',
  binding: { type: 'name', target, ...options },
});
const context = (eventKind, invitation, rest = {}) => ({ eventKind, heroTextContext: { invitation, ...rest } });
const wedding = {
  groomLastName: '박', groomFirstName: '정우', brideLastName: '김', brideFirstName: '수지',
  heroEnglishNames: { groom: { lastName: 'Park', firstName: 'Jungwoo' }, bride: { firstName: 'Suzy' } },
};
test('combined venue binding uses current venue and detail only in all six kinds', () => {
  const preset = { id: 'place', source: 'custom', text: 'DEMO', binding: { type: 'field', target: 'venueWithDetail' },
    x: 33, fontSize: 18, textWidthEnabled: true, textWidthPercent: 80 };
  const [saved] = JSON.parse(JSON.stringify([preset]));
  for (const [kind] of EVENT_KIND_OPTIONS) {
    assert.ok(heroFieldsFor(kind).includes('venueWithDetail'));
    const invitation = { heroPresetId: 'p1', venue: ' 디어데이 홀 ', venueAddress: '기본주소', venueDetail: '3층\n 사브홀' };
    const [loaded] = composeHeroTextLayers([saved], invitation);
    assert.deepEqual(loaded, saved);
    const resolve = (patch = {}, rest) => resolveHeroText(loaded, context(kind, { ...invitation, ...patch }, rest));
    assert.equal(resolve(), '디어데이 홀 3층 사브홀');
    assert.equal(resolve({ venue: '새 장소', venueDetail: '2층' }, { allowDemo: false }), '새 장소 2층');
    assert.equal(resolve({ venue: '' }), '3층 사브홀');
    assert.equal(resolve({ venueDetail: '' }), '디어데이 홀');
    assert.equal(resolve({ venue: '', venueDetail: '  ' }), '');
    assert.equal(resolve({}, { fields: { venue: { state: 'none' } } }), '');
    const overrides = normalizeHeroBoundOverrides({ p1: { place: '직접 입력' } });
    assert.equal(resolve({ heroBoundTextOverrides: overrides }), '직접 입력');
    delete overrides.p1.place;
    assert.equal(resolve({ heroBoundTextOverrides: overrides }), '디어데이 홀 3층 사브홀');
    const sample = mergeCompletedTemplateSamples({ venue: '디어데이 홀', venue_detail: '3층', venue_address: '기본주소' }, { venue_detail: '2층' });
    assert.equal(resolveHeroText(loaded, context(kind, sampleContentToInvitation(sample, kind))), '디어데이 홀 2층');
  }
});
test('bound names support the six event kinds, ordering, initials, lines and optional parts', () => {
  for (const [kind, target] of [['wedding','groom'],['first_birthday','childName'],['birthday','person1Name'],
    ['milestone_birthday','person1Name'],['gathering','hostName'],['opening','person1Name']]) {
    assert.equal(resolveHeroText(layer(target), context(kind, { [target]: '김민수' })), '김민수');
  }
  const value = context('wedding', wedding);
  assert.equal(resolveHeroText(layer('groom', { format: 'characters' }), value), '박\n정\n우');
  assert.equal(resolveHeroText(layer('groom', { format: 'lines' }), value), '박\n정우');
  assert.equal(resolveHeroText(layer('groom', { language: 'en', format: 'reverse', casing: 'upper' }), value), 'JUNGWOO PARK');
  assert.equal(resolveHeroText(layer('couple', { language: 'en', format: 'initials', casing: 'lower', separator: '\n&\n' }), value), 'p.j\n&\ns');
  assert.equal(resolveHeroText(layer('bride', { language: 'en' }), value), 'Suzy');
  assert.deepEqual(heroEnglishRoles([layer('groom', { language: 'en' }), {...layer('bride',{language:'en'}), visible:false}]), ['groom']);
  assert.deepEqual(heroEnglishRoles([layer('couple', { language: 'en' })], {'layer-1':{visible:false}}), []);
  assert.deepEqual(heroEnglishRoles([layer('couple', { language: 'en' })]), ['groom','bride']);
});
test('schedule parsing validates civil dates and handles missing portions without a timezone conversion', () => {
  const format = (key, date, time) => formatHeroSchedule(date, time, heroScheduleFormats[key][1]);
  assert.equal(format('classic','2026-12-05','14:00'), '2026. 12. 05 SAT');
  assert.equal(format('long','2024-02-29',''), 'February 29, 2024');
  assert.equal(format('date','2026-02-29',''), '');
  assert.equal(format('date','2026-04-30',''), '2026.04.30');
  assert.equal(format('date','2026-04-31',''), '');
  assert.equal(format('weekdayTime','2026-12-05','00:00'), 'SAT, 12AM');
  assert.equal(format('weekdayTime','2026-12-05','12:09'), 'SAT, 12:09PM');
  assert.equal(format('koreanShort','','14:00'), '오후 2시');
  assert.equal(format('numeric','2026-12-05','24:00'), '2026.12.05');
  assert.equal(format('time','2026-12-05','14:00'), '14:00');
  assert.equal(format('weekday','2026-12-05',''), '토요일');
  assert.equal(normalizeHeroBinding({type:'schedule',preset:'custom',format:'{unknown}'}), null);
  assert.equal(formatHeroSchedule('2026-12-05','14:00','{YYYY}\n{HH}:{mm}'), '2026\n14:00');
});
test('preserves legacy display, blank overrides and preset scope, while suppressing public demo and hidden inputs', () => {
  const current = layer('groom');
  const invitation = { ...wedding, heroPresetId:'p1', heroTextOverrides:{'layer-1':'old ignored'},
    heroBoundTextOverrides:{p1:{'layer-1':''},p2:{'layer-1':'different'}} };
  const view = context('wedding', invitation);
  assert.equal(resolveHeroText(current, view), '');
  assert.equal(resolveHeroText({...current,binding:null}, {...view,heroName:'legacy'}), 'legacy');
  assert.equal(resolveHeroText({...current,binding:null,source:'custom',text:'fixed'}, view), 'fixed');
  assert.equal(resolveHeroText(current, context('wedding',{...invitation,heroPresetId:'p2'})), 'different');
  const restored = {...invitation,heroBoundTextOverrides:{p2:{'layer-1':'different'}}};
  assert.equal(resolveHeroText(current, context('wedding',restored)), '박정우');
  assert.equal(resolveHeroText(current, context('wedding',restored,{fields:{subject:{state:'none'}}})), '');
  assert.equal(resolveHeroText(current, context('wedding',{}, {allowDemo:false})), '');
  assert.equal(resolveHeroText(current, context('wedding',{})), 'DEMO');
  assert.equal(resolveHeroText({id:'b',text:'Demo',binding:{type:'field',target:'venueDetail'}},
    context('opening',{venueAddress:'기본',venueDetail:'상세'})), '상세');
  assert.deepEqual(normalizeHeroBoundOverrides({p1:{'layer-1':'',invalid:8}}), {p1:{'layer-1':''}});
});
test('samples inherit field by field, preserve an explicit blank, and restore common values on deletion', () => {
  const common = {groom:{lastName:'Park',firstName:'Jungwoo'},bride:{firstName:'Suzy'}};
  const partial = {groom:{firstName:''}};
  assert.deepEqual(mergeHeroEnglishNames(common, partial), {groom:{lastName:'Park',firstName:''},bride:{firstName:'Suzy'}});
  const restored = editHeroEnglishName(partial,'groom','firstName',undefined);
  assert.deepEqual(mergeHeroEnglishNames(common, restored), common);
  const sample = mergeCompletedTemplateSamples({heroEnglishNames:common},{heroEnglishNames:partial});
  assert.deepEqual(sampleContentToInvitation(sample,'wedding').heroEnglishNames, mergeHeroEnglishNames(common,partial));
  assert.equal(sampleContentToInvitation(sample,'first_birthday').heroEnglishNames, undefined);
});

test('design overrides are preset scoped and cannot supply a binding', () => {
  const original = { id: 'layer-1', text: 'Fixed', source: 'custom', x: 40 };
  const invitation = { heroPresetId: 'new', heroLayerOverridesPresetId: 'old',
    heroLayerOverrides: { 'layer-1': { x: 90, binding: layer('groom').binding } },
    heroExtraTextLayers: [{ ...layer('bride'), id: 'extra' }] };
  const [foreign, extra] = composeHeroTextLayers([original], invitation);
  assert.equal(foreign.x, 40);
  assert.equal(extra.binding, null);
  const [active] = composeHeroTextLayers([original], { ...invitation, heroPresetId: 'old' });
  assert.equal(active.x, 90);
  assert.equal(active.binding, null);
});

test('legacy text accepted on the cover is also recognized by the editor after binding opt-in', () => {
  const invitation = { ...wedding, heroPresetId: 'p1', heroTextOverrides: { 'layer-1': '' } };
  for (const source of ['host', 'note', 'custom']) {
    const current = { ...layer('groom'), source };
    assert.equal(resolveHeroText(current, context('wedding', invitation)), '');
  }
  assert.equal(resolveHeroText({ ...layer('groom'), source: 'schedule' }, context('wedding', invitation)), '박정우');
});

test('additional schedule presets preserve minute precision and multiline output', () => {
  const cases = {
    compactWeekdayTime: '12.05 SAT 2PM',
    compactEnglishTime: 'DEC 05 2PM',
    compactEnglishWeekdayTime: 'DEC 05 SAT 2PM',
    compactNumericTime: '12.05 (SAT) 14:00',
    longUpperTime: 'DECEMBER 5, 2PM',
    fullWeekdayTime: '2026.12.05 SAT 2PM',
    koreanCompactWeekday: '12.05 (토) 오후 2시',
    koreanMonthWeekday: '12월 5일 (토) 오후 2시',
    compactWeekdayLines: '12.05\nSAT 2PM',
    englishWeekdayLines: 'DEC 05\nSATURDAY · 2PM',
  };
  const format = (key, date, time) => formatHeroSchedule(date, time, heroScheduleFormats[key][1]);
  for (const [key, expected] of Object.entries(cases)) {
    assert.deepEqual(normalizeHeroBinding({type:'schedule',preset:key}), {type:'schedule',preset:key});
    assert.equal(format(key,'2026-12-05','14:00'), expected);
    assert.equal(format(key,'',''), '');
  }
  assert.equal(format('compactWeekdayTime','2026-12-05','00:30'), '12.05 SAT 12:30AM');
  assert.equal(format('compactEnglishTime','2026-12-05','12:05'), 'DEC 05 12:05PM');
  assert.equal(format('koreanCompactWeekday','2026-12-05','14:30'), '12.05 (토) 오후 2시 30분');
  assert.equal(format('compactWeekdayLines','2026-12-05',''), '12.05\nSAT');
  assert.equal(format('englishWeekdayLines','2026-12-05',''), 'DEC 05\nSATURDAY');
  assert.equal(format('englishWeekdayLines','','14:30'), '2:30PM');
});


test('eight date-only formats use the shared renderer without depending on the event time', () => {
  const cases = {
    koreanDateMonthDay: "12월 5일",
    koreanDateWeekday: "12월 5일 토요일",
    koreanDateShortWeekday: "12월 5일 (토)",
    numericDateKoreanWeekday: "12.05 (토)",
    koreanDateYear: "2026년 12월 5일",
    koreanDateYearWeekday: "2026년 12월 5일 토요일",
    englishMonthDayWeekdayUpper: "DEC 05 SATURDAY",
    englishMonthDayWeekdayLong: "December 5, Saturday",
  };
  const dateGroup = heroScheduleGroups.find(([label]) => label === '날짜 단독')[1];
  const allKeys = heroScheduleGroups.flatMap(([, keys]) => keys);
  assert.equal(Object.keys(heroScheduleFormats).length, 49);
  assert.equal(dateGroup.length, 21);
  assert.equal(new Set(allKeys).size, allKeys.length);
  assert.deepEqual(new Set(allKeys), new Set(Object.keys(heroScheduleFormats)));
  for (const [preset, expected] of Object.entries(cases)) {
    assert.ok(dateGroup.includes(preset));
    const binding = { type: 'schedule', preset };
    assert.deepEqual(normalizeHeroBinding(JSON.parse(JSON.stringify(binding))), binding);
    const [label, format] = heroScheduleFormats[preset];
    assert.equal(label, expected);
    for (const time of ['', '00:00', '14:30', '23:59']) {
      assert.equal(formatHeroSchedule('2026-12-05', time, format), expected);
      for (const [kind] of EVENT_KIND_OPTIONS) {
        const current = { id: 'date-layer', text: 'DEMO', binding };
        const presentation = { ...context(kind, {}, { allowDemo: false }), eventDate: '2026-12-05', eventTime: time };
        assert.equal(resolveHeroText(current, presentation), expected);
        assert.equal(resolveHeroText(current, { ...presentation, eventDate: '' }), '');
      }
    }
    assert.equal(formatHeroSchedule('2026-02-29', '14:30', format), '');
    assert.equal(formatHeroSchedule('', '14:30', format), '');
  }
  assert.equal(formatHeroSchedule('2024-02-29', '', heroScheduleFormats.koreanDateWeekday[1]), '2월 29일 목요일');
  assert.equal(formatHeroSchedule('2027-11-30', '', heroScheduleFormats.koreanDateWeekday[1]), '11월 30일 화요일');
});
