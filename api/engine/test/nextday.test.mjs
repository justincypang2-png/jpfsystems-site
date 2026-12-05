// Next day first: eBay is asked for 200 results, and slower items are held back once next-day ones exist.
const { default: worker } = await import('../../worker.js?nextday=' + Date.now());
const ok=(c,m)=>{ if(!c){ console.error('FAIL',m); process.exitCode=1;} else console.log('ok  ',m); };
const iso=d=>new Date(Date.now()+d*864e5).toISOString();
let mode='mixed', asked='';
globalThis.fetch = async (u) => { u=String(u);
  if (u.includes('oauth2/token')) return new Response(JSON.stringify({access_token:'T', expires_in:7200}));
  if (u.includes('itemLocationRegion')) return new Response(JSON.stringify({ itemSummaries: [] }));
  asked=u;
  const item=(i,days)=>({ title:'Kettle model '+i, price:{value:String(20+i)}, itemWebUrl:'https://www.ebay.co.uk/itm/'+i, shippingOptions:[{shippingCost:{value:'0.00'}, maxEstimatedDeliveryDate: iso(days)}] });
  // mixed: 10 slow sellers listed first, then 6 next-day; slow: only slow sellers
  const list = mode==='mixed' ? [...[...Array(10)].map((_,i)=>item(i,4)), ...[...Array(6)].map((_,i)=>item(20+i,1))] : [...Array(10)].map((_,i)=>item(40+i,4));
  return new Response(JSON.stringify({ itemSummaries: list })); };
const env={ EBAY_CLIENT_ID:'id', EBAY_CLIENT_SECRET:'s', DB:{ prepare(){ return { bind(){return this;}, async all(){ throw new Error('no table'); } }; } } };
const s=async q=>(await (await worker.fetch(new Request('https://api.test/search?q='+encodeURIComponent(q)+'&area=SE1'),env)).json()).products;
let r=await s('kettle');
ok(/limit=200/.test(asked), 'asks eBay for 200 results, not 50');
const tm=r.filter(p=>p.speed==='tomorrow').length, later=r.filter(p=>p.speed==='later').length;
ok(tm===6, 'all 6 next-day sellers shown, even though eBay listed them after 10 slow ones (got '+tm+')');
ok(later===3, 'only 3 slower items once next-day ones exist (got '+later+')');
ok(r.findIndex(p=>p.speed==='later') > r.findLastIndex(p=>p.speed==='tomorrow'), 'next-day items come before slower ones');
mode='slow'; r=await s('kettle model');
ok(r.filter(p=>p.speed==='later').length===6, 'with nothing next-day, up to 6 slower items still show (got '+r.filter(p=>p.speed==='later').length+')');
