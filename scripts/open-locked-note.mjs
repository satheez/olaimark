#!/usr/bin/env node
// Opens a locked note without Olaimark. Needs Node.js and your key, nothing else.
//   node scripts/open-locked-note.mjs "path/to/note.olai"
// The key is asked for, so that it doesn't end up in your shell history.
import crypto from 'node:crypto';
import fs from 'node:fs';
import readline from 'node:readline/promises';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const MAGIC = 'OLAIMARK-LOCKED-1';
const hkdf = (input, salt, info, n = 32) => Buffer.from(crypto.hkdfSync('sha256', input, salt, info, n));

export function canonical(typed) {
  const key = typed.toUpperCase().replace(/[-–—\s]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (key.length !== 32) throw new Error(`A key has 32 letters and numbers. This has ${key.length}.`);
  if (check(key.slice(0, 30)) !== key.slice(30)) throw new Error('There is a typing mistake in the key.');
  return key;
}
export function check(body) {
  const h = crypto.createHash('sha256').update(`olaimark/v1/check${body}`).digest();
  return ALPHABET[h[0] & 31] + ALPHABET[h[1] & 31];
}
export const identifier = (key) => hkdf(key, 'olaimark', 'olaimark/v1/id', 8).toString('hex');

export function seal(text, typed, salt = crypto.randomBytes(16), nonce = crypto.randomBytes(12)) {
  const key = canonical(typed);
  const header = `${MAGIC} ${identifier(key)} ${salt.toString('hex')}`;
  const c = crypto.createCipheriv('aes-256-gcm', hkdf(hkdf(key, 'olaimark', 'olaimark/v1/master'), salt, 'olaimark/v1/note'), nonce);
  c.setAAD(Buffer.from(header));
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return `${header}\n${Buffer.concat([nonce, body, c.getAuthTag()]).toString('base64')}\n`;
}

export function open(file, typed) {
  const key = canonical(typed);
  const [header, data] = file.split(/\r?\n/);
  const [magic, id, salt] = header.split(' ');
  if (magic !== MAGIC) throw new Error('That is not a locked Olaimark note.');
  if (id !== identifier(key)) throw new Error('This note was locked with a different key.');
  const body = Buffer.from(data, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', hkdf(hkdf(key, 'olaimark', 'olaimark/v1/master'), Buffer.from(salt, 'hex'), 'olaimark/v1/note'), body.subarray(0, 12));
  d.setAAD(Buffer.from(header));
  d.setAuthTag(body.subarray(-16));
  return Buffer.concat([d.update(body.subarray(12, -16)), d.final()]).toString('utf8');
}

if (process.argv[1] && import.meta.url === new URL(`file://${encodeURI(fs.realpathSync(process.argv[1]))}`).href) {
  if (!process.argv[2]) { console.error('Usage: node open-locked-note.mjs note.olai'); process.exit(64); }
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  const typed = await rl.question('Key: ');
  rl.close();
  try {
    const note = JSON.parse(open(fs.readFileSync(process.argv[2], 'utf8'), typed));
    process.stdout.write(`${note.title}\n\n${note.text}`);
  } catch (e) { console.error(e.message); process.exit(1); }
}
