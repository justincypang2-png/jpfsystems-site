// Two ranking leaks from the lab's last 24 hours of trials, fixed 31 Dec 2026 (06:50 sprint run, read from lab_runs):
// 1) The 02:17 trial on 31 Dec (theme-not-item, probe "christmas tree") found three things that hang ON a tree passing
//    for the tree in NoLag Direct's results: "Golden Mirror Acrylic Christmas Tree Ornaments DIY Hanging Decorations -
//    20PCS" (£9.00), "DIY Christmas Tree Craft Kit Handmade Ornaments Hanging Decorations - 3PCS" (£11.00) and
//    "Christmas Tree Garland Banner Fireplace Wall Hanging Home Decoration" (£11.00). "ornaments?" and "garlands?"
//    join partFor's trailing words (own-engine.js): a garland or ornament named after the searched thing is its
//    decoration, not the thing. Searching "ornaments" or "garland" still finds them.
// 2) The 21:17 trial on 30 Dec (parts-not-products, probe "monitor") found "Gemini Sound SMX-3BT 100W Bluetooth Studio
//    Monitor Speakers" (£67.00) among NoLag Direct's real computer monitors. A "studio monitor" / "monitor speakers"
//    is a speaker; new rule speakerNotMonitor (own-engine.js) moves it out of a plain "monitor" search while "studio
//    monitor", "monitor speakers" and "audio monitor" searches keep it.
// Accessories and other-things are moved below real results, never removed. Pure functions; no network, no database.
import { partFor, otherThing, speakerNotMonitor } from '../../lab/experiments/own-engine.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); fail++; process.exitCode = 1; } else { console.log('ok  ', m); pass++; } };

// 1) Ornaments and garlands named after the searched thing (names reach partFor lowercased, as otherThing passes them).
ok(partFor('golden mirror acrylic christmas tree ornaments diy hanging decorations - 20pcs', ['christmas', 'tree']),
  'tree ornaments are decorations for the tree, not the tree (02:17 trial, 31 Dec)');
// The 02:17 trial's second find, "DIY Christmas Tree Craft Kit Handmade Ornaments Hanging Decorations - 3PCS", is NOT
// caught here: "ornaments" sits four words after "tree" ("tree craft kit handmade ornaments"), and the trailing rule
// only reads the word right after the searched one — on purpose, because a wider window would need to judge the words
// between, and a wrong guess hides a real product. That one stays for the theme-not-item experiment (Sandbox, JP's
// approval) to move down. This test pins the deliberate miss so a later widening is a conscious choice, not a drift.
ok(!partFor('diy christmas tree craft kit handmade ornaments hanging decorations - 3pcs', ['christmas', 'tree']),
  'ornaments four words past "tree" are left alone (deliberate: only the word right after is judged)');
ok(partFor('christmas tree garland banner fireplace wall hanging home decoration', ['christmas', 'tree']),
  'a tree garland hangs on the tree, it is not the tree');
ok(!partFor('golden mirror acrylic christmas tree ornaments diy hanging decorations - 20pcs', ['christmas', 'tree', 'ornaments']),
  'searching "christmas tree ornaments" still finds the ornaments');
ok(!partFor('golden mirror acrylic christmas tree ornaments diy hanging decorations - 20pcs', ['tree', 'ornament']),
  'the singular "ornament" searched finds them too (stem match)');
ok(!partFor('christmas tree garland banner fireplace wall hanging home decoration', ['christmas', 'garland']),
  'searching "christmas garland" still finds the garland');
ok(!partFor('habitat 6ft pre-lit mixed pine christmas tree - green', ['christmas', 'tree']),
  'a real tree stays real: no trailing accessory word follows "tree"');
ok(!partFor('ceramic ornament elephant figurine grey', ['elephant']),
  'an ornament OF a thing names the thing after "ornament", so an "elephant" search keeps it (word order matters)');

// 2) Studio monitors are speakers, not screens (21:17 trial, 30 Dec).
ok(speakerNotMonitor('gemini sound smx-3bt 100w bluetooth studio monitor speakers', ['monitor']),
  'the Gemini studio monitor speakers leave a plain "monitor" search');
ok(otherThing('Gemini Sound SMX-3BT 100W Bluetooth Studio Monitor Speakers', ['monitor']),
  'otherThing carries the rule, so rank() moves it down');
ok(!speakerNotMonitor('gemini sound smx-3bt 100w bluetooth studio monitor speakers', ['studio', 'monitor']),
  'searching "studio monitor" keeps it: that is what it is');
ok(!speakerNotMonitor('gemini sound smx-3bt 100w bluetooth studio monitor speakers', ['monitor', 'speakers']),
  'searching "monitor speakers" keeps it too');
ok(!speakerNotMonitor('lg ultragear 27gs60qc 27 inch qhd curved gaming monitor', ['monitor']),
  'a real screen stays: nothing says studio monitor or monitor speakers');
ok(!speakerNotMonitor('dell p2422h 24 inch full hd monitor with speakers', ['monitor']),
  'a screen "with speakers" is still a screen ("monitor with speakers" is not "monitor speakers")');
ok(!speakerNotMonitor('sony bravia bluetooth speaker stand', ['speaker']),
  'the rule only judges monitor searches');

console.log(`${pass} passed, ${fail} failed`);
