const test = require('node:test');
const assert = require('node:assert/strict');
const { lineReader } = require('../cli-output.cjs');

test('Compiler lines and characters split across chunks are delivered whole', () => {
  const lines = [], reader = lineReader(line => lines.push(line));
  const bytes = Buffer.from('main.ino:12:3: error: ‘é’ was not declared\r\nnext\n');
  let text = '';
  for (const byte of bytes) text += reader.push(Buffer.from([byte]));
  text += reader.end();
  assert.deepEqual(lines, ['main.ino:12:3: error: ‘é’ was not declared', 'next']);
  assert.equal(text, bytes.toString());
});

test('The last line is delivered without a trailing newline', () => {
  const lines = [], reader = lineReader(line => lines.push(line));
  reader.push(Buffer.from('one\ntwo')); assert.deepEqual(lines, ['one']);
  reader.end(); assert.deepEqual(lines, ['one', 'two']);
});
