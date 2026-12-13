import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { makeZip, crc32, toBase64 } from '../src/zip.js';

test('crc32 matches the usual check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('another zip reader opens the export, names and text intact', () => {
  const files = [
    { path: 'Work/Plan.md', text: '---\ntags: [work]\n---\n\n# Plan\n', mtime: Date.UTC(2026, 11, 13, 10, 30) },
    { path: 'சோதனை.md', text: 'வணக்கம் hello\n' },
    { path: 'Empty.txt', text: '' },
  ];
  const b64 = toBase64(makeZip(files));
  const read = execFileSync('python3', ['-I', '-c', [
    'import sys, base64, io, zipfile, json',
    'z = zipfile.ZipFile(io.BytesIO(base64.b64decode(sys.stdin.read())))',
    'assert z.testzip() is None',
    'print(json.dumps({i.filename: z.read(i).decode() for i in z.infolist()}, ensure_ascii=False))',
  ].join('\n')], { input: b64 }).toString();
  assert.deepEqual(JSON.parse(read), Object.fromEntries(files.map((f) => [f.path, f.text])));
});
