// Idea 3: shouty eBay titles are tidied for display; ordinary titles are left alone.
const { tidyTitle } = await import('../../worker.js');
const ok=(c,m)=>{ if(!c){ console.error('FAIL',m); process.exitCode=1;} else console.log('ok  ',m); };
const t = x => { const r = tidyTitle(x); console.log('     ', JSON.stringify(x), '→', JSON.stringify(r)); return r; };
ok(t('🔥🔥 PS5 CONTROLLER DUALSENSE WHITE ✅ FREE NEXT DAY DELIVERY 🔥') === 'PS5 Controller Dualsense White', 'emojis, promo phrase and capitals tidied, PS5 kept');
ok(t('USB C CHARGER 20W FAST CHARGING PLUG FOR IPHONE 15 *** UK SELLER ***') === 'USB C Charger 20W Fast Charging Plug for Iphone 15', 'USB kept, 20W kept, UK SELLER and stars gone');
ok(t('Sony PlayStation 5 Console Slim Disc Edition') === 'Sony PlayStation 5 Console Slim Disc Edition', 'a normal title is unchanged');
ok(t('Anker USB-C Charger, 20W, PD') === 'Anker USB-C Charger, 20W, PD', 'mixed-case title with codes unchanged');
ok(t('Advent Calendar 2026 Completely Sold Out!!') === 'Advent Calendar 2026 Completely Sold Out', 'exclamation marks removed, words kept');
ok(t('HDMI 2.1 CABLE 2M 8K 4K 120HZ - - FAST & FREE P&P') === 'HDMI 2.1 Cable 2M 8K 4K 120HZ', 'promo tail and dangling dashes removed');
ok(t('🔥🔥🔥') === '🔥🔥🔥' && t('') === '', 'never empties a title completely');
ok(t('Kettle 1.7L Brand New in Box') === 'Kettle 1.7L', 'new in box removed');

// Idea 10: eBay listings whose title says they are sold out are left out of results.
const { soldOutTitle } = await import('../../worker.js');
ok(soldOutTitle('Advent Calendar 2026 Completely Sold Out!!'), 'sold out title is left out (the 6 Dec advent calendar case)');
ok(soldOutTitle('LEGO Star Wars Advent Calendar - OUT OF STOCK') && soldOutTitle('Kettle SOLD-OUT') && soldOutTitle('Air fryer currently unavailable'), 'out of stock / sold-out / currently unavailable are left out');
ok(!soldOutTitle('Lego Advent Calendar - Back in stock, sold out last year') && !soldOutTitle('Restocked! Sold out everywhere air fryer'), 'a title that says back in stock or restocked is kept');
ok(!soldOutTitle('Sony WH-1000XM5 Headphones') && !soldOutTitle('Outdoor stockpot 10L') && !soldOutTitle(''), 'ordinary titles are kept (stockpot is not "no stock")');
