import assert from 'node:assert/strict';
import test from 'node:test';
import { selectLandingOccasionItems } from '../lib/landing-occasion-items.mjs';

const item=(id,category,extra={})=>({id,category,thumbnail_1_url:`/${id}.webp`,is_visible:true,...extra});

test('interleaves all five non-wedding categories while preserving per-category ordering',()=>{
 const input=[
  item('w1','wedding'),item('g1','gathering'),item('g2','gathering'),item('g3','gathering'),
  item('o1','opening'),item('o2','opening'),item('f1','first-birthday'),
  item('b1','birthday'),item('b2','birthday'),item('m1','milestone_birthday')
 ];
 const result=selectLandingOccasionItems(input);
 assert.deepEqual(result.map(t=>t.id),['g1','o1','f1','b1','m1','g2','o2','b2','g3']);
 assert.deepEqual(result.slice(0,5).map(t=>t.label),['모임·행사','개업·오픈','돌잔치','생일','환갑·칠순·팔순']);
 assert.equal(input.some(t=>'label' in t),false);
});

test('excludes hidden, missing-cover, wedding and unsupported templates, and handles empty categories',()=>{
 const input=[item('a','opening'),item('z','wedding'),item('x','birthday',{is_visible:false}),
  item('y','gathering',{thumbnail_1_url:null}),item('u','unknown'),item('b','opening'),null];
 assert.deepEqual(selectLandingOccasionItems(input).map(t=>t.id),['a','b']);
 assert.deepEqual(selectLandingOccasionItems([]),[]);
 assert.deepEqual(selectLandingOccasionItems(),[]);
});

test('newly published templates are included automatically without a fixed per-category limit',()=>{
 const base=Array.from({length:30},(_,i)=>item(`g${i}`,'gathering'));
 const extra=item('new','opening');
 assert.equal(selectLandingOccasionItems(base).length,30);
 const updated=selectLandingOccasionItems([...base,extra]);
 assert.equal(updated.length,31);
 assert.equal(updated[1].id,'new');
 assert.deepEqual(updated.filter(t=>t.category==='gathering').map(t=>t.id),base.map(t=>t.id));
});
