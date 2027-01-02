#!/usr/bin/env node
/**
 * Downloads all open-licensed Bible archives and study datasets into data/raw/.
 * Safe to re-run; skips files that already exist unless --force is passed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const RAW_DIR = path.join(ROOT, 'data', 'raw');
const force = process.argv.includes('--force');

const SOURCES = [
  {
    name: 'cmncbs_usfm.zip',
    label: 'Biblica Open Chinese Contemporary Bible (Simplified, CC BY-SA 4.0)',
    url: 'https://ebible.org/Scriptures/cmncbs_usfm.zip',
  },
  {
    name: 'cmncbt_usfm.zip',
    label: 'Biblica Open Chinese Contemporary Bible (Traditional, CC BY-SA 4.0)',
    url: 'https://ebible.org/Scriptures/cmncbt_usfm.zip',
  },
  {
    name: 'cmn-cu89s_usfm.zip',
    label: 'Chinese Union Version Simplified (New Punctuation, Public Domain)',
    url: 'https://ebible.org/Scriptures/cmn-cu89s_usfm.zip',
  },
  {
    name: 'bsb_complete.json',
    label: 'Berean Standard Bible + Human Audio Links (Public Domain)',
    url: 'https://bible.helloao.org/api/BSB/complete.json',
  },
  {
    name: 'tyndale_complete.json',
    label: 'Tyndale Open Study Notes & Book Introductions (CC BY-SA 4.0)',
    url: 'https://bible.helloao.org/api/c/tyndale/complete.json',
  },
  {
    name: 'tsk_complete.json',
    label: 'Treasury of Scripture Knowledge Cross-References (Public Domain)',
    url: 'https://bible.helloao.org/api/c/tsk/complete.json',
  },
  {
    name: 'calvincommentaries_complete.json',
    label: "John Calvin's Collected Commentaries (48 Books, Public Domain)",
    url: 'https://bible.helloao.org/api/c/calvincommentaries/complete.json',
  },
  {
    name: 'calvin_institutes.xml',
    label: "John Calvin's Institutes of the Christian Religion (1559 / Henry Beveridge 1845, Public Domain)",
    url: 'https://www.ccel.org/ccel/calvin/institutes.xml',
  },
];

fs.mkdirSync(RAW_DIR, { recursive: true });

for (const src of SOURCES) {
  const dest = path.join(RAW_DIR, src.name);
  if (!force && fs.existsSync(dest) && fs.statSync(dest).size > 1000) {
    console.log(`[skip] ${src.name} (${(fs.statSync(dest).size / 1024 / 1024).toFixed(2)} MB)`);
    continue;
  }
  console.log(`[fetch] ${src.label} -> ${src.name}`);
  const res = await fetch(src.url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${src.url}: HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  console.log(`[ok]   ${src.name} (${(buf.length / 1024 / 1024).toFixed(2)} MB)`);
}

console.log('All raw open Bible resources are ready in data/raw/.');
