// The streaming CSV reader must agree with parseCSV exactly, however the bytes are cut up.
// Born 16 Dec 2026: IT-Supplies' first Awin feed was too big to hold whole, so rows now
// stream; these checks cut the same text at every possible point and expect identical rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV, rowsFromChunks } from '../import.mjs';

const collect = async (chunks) => { const out = []; for await (const r of rowsFromChunks(chunks)) out.push(r); return out; };
const pieces = (text, size) => { const out = []; for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size)); return out; };

const TRICKY = '﻿Name,Price,"Notes"\r\n"Dell ""Latitude"" 5420",299.99,"has, commas\nand a second line"\r\nPlain mouse,9.50,\r\n"Trailing quote""",1,"x"\n';

test('char-by-char chunks give the same rows as the whole text', async () => {
  const whole = parseCSV(TRICKY);
  assert.deepEqual(await collect(pieces(TRICKY, 1)), whole);
  assert.deepEqual(await collect(pieces(TRICKY, 2)), whole);
  assert.deepEqual(await collect(pieces(TRICKY, 7)), whole);
  assert.deepEqual(await collect([TRICKY]), whole);
});

test('pipe-delimited feeds sniff their delimiter', async () => {
  const text = 'name|price\nUSB lead|3.99\nKettle|24.00\n';
  assert.deepEqual(await collect(pieces(text, 3)), parseCSV(text));
});

test('a cut between a doubled quote keeps the quote in the field', async () => {
  const text = 'a,b\n"say ""hi"" now",2\n';
  for (let cut = 1; cut < text.length; cut++) {
    assert.deepEqual(await collect([text.slice(0, cut), text.slice(cut)]), parseCSV(text), 'cut at ' + cut);
  }
});

test('a feed with no final newline keeps its last row', async () => {
  const text = 'name,price\nLast item,5.00';
  assert.deepEqual(await collect(pieces(text, 4)), parseCSV(text));
});
