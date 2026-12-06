// Next day first: eBay is asked for 200 results, and slower items are held back once next-day ones exist.
const { default: worker } = await import('../../worker.js?nextday=' + Date.now());
const ok=(c,m)=>{ if(!c){ console.error('FAIL',m); process.exitCode=1;} else console.log('ok  ',m); };
const iso=d=>new Date(Date.now()+d*864e5).toISOString();
let mode='mixed', asked='';
globalThis.fetch = async (u) => { u=String(u);
  if (u.includes('oauth2/token')) return new Response(JSON.stringify({access_token:'T', expires_in:7200}));
  if (/itemLocationRegion|itemLocationCountry:(?!GB)/.test(decodeURIComponent(u))) return new Response(JSON.stringify({ itemSummaries: [] }));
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

// Soonest first among slower items, and the trace counts arrivals by day
mode='spread';
const realFetch=globalThis.fetch;
globalThis.fetch = async (u) => { u=String(u); if (u.includes('oauth2/token')||u.includes('itemLocationRegion')) return realFetch(u);
  const item=(i,days)=>({ title:'Toaster '+i, price:{value:String(20+i)}, itemWebUrl:'https://www.ebay.co.uk/itm/t'+i, shippingOptions:[{shippingCost:{value:'0.00'}, maxEstimatedDeliveryDate: iso(days)}] });
  return new Response(JSON.stringify({ itemSummaries: [item(1,5), item(2,4), item(3,3), item(4,5), item(5,2), item(6,6), item(7,3), item(8,4)] })); };
const tr=await (await worker.fetch(new Request('https://api.test/search?q=toaster&area=SE1&trace=1'),env)).json();
const dates=tr.products.filter(p=>p.speed==='later').map(p=>p.arriveDate);
ok(dates.length===6 && dates.every((d,i)=>!i||dates[i-1]<=d), 'slower items are listed soonest first: '+dates.join(', '));
ok(!dates.includes(new Date(Date.now()+6*864e5).toISOString().slice(0,10)), 'the slowest (6 days) is the one left out');
const bd=tr.trace.sources.find(x=>x.id==='ebay').byDay;
ok(bd && Object.values(bd).reduce((a,b)=>a+b,0)===8, 'trace counts eBay arrivals by day: '+JSON.stringify(bd));

// Listings with no delivery estimate: at most 2, so dated ones aren't pushed down
globalThis.fetch = async (u) => { u=String(u); if (u.includes('oauth2/token')||u.includes('itemLocationRegion')) return realFetch(u);
  const item=(i,days)=>({ title:'Blender '+i, price:{value:String(20+i)}, itemWebUrl:'https://www.ebay.co.uk/itm/b'+i, shippingOptions:[days==null?{shippingCost:{value:'0.00'}}:{shippingCost:{value:'0.00'}, maxEstimatedDeliveryDate: iso(days)}] });
  return new Response(JSON.stringify({ itemSummaries: [item(1,null), item(2,null), item(3,null), item(4,null), item(5,3), item(6,4)] })); };
const rb=(await (await worker.fetch(new Request('https://api.test/search?q=blender&area=SE1'),env)).json()).products;
ok(rb.filter(p=>p.speed==='unknown').length===2 && rb.filter(p=>p.speed==='later').length===2, 'only 2 no-estimate listings; both dated ones still show');
