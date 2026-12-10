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
