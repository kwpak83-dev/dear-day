// Public collection API returns templates in the saved category order.
const CATEGORIES = [
 ["gathering","모임·행사"],
 ["opening","개업·오픈"],
 ["first-birthday","돌잔치"],
 ["birthday","생일"],
 ["milestone_birthday","환갑·칠순·팔순"]
];

export function selectLandingOccasionItems(items = []) {
 const groups = new Map(CATEGORIES.map(([category,label])=>[category,{label,items:[]}]));
 for (const item of items) {
  const group=groups.get(item?.category);
  if(group&&item.thumbnail_1_url&&item.is_visible!==false)group.items.push({...item,label:group.label});
 }
 const buckets=[...groups.values()].map(group=>group.items);
 const selected=[];
 const rounds=Math.max(...buckets.map(bucket=>bucket.length));
 // Interleave the categories while preserving each category's collection order.
 for(let index=0;index<rounds;index++){
  for(const bucket of buckets)if(index<bucket.length)selected.push(bucket[index]);
 }
 return selected;
}
