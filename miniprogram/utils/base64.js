// Small dependency-free UTF-8 base64 decoder for WeChat mini-program runtimes.
const TABLE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeBase64Utf8(input) {
  if (typeof input !== 'string') throw new Error('无效的 base64 内容');
  let value = input.trim().replace(/^data:[^,]*;base64,/i, '').replace(/\s+/g, '');
  if (!value) return '';
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error('无效的 base64 内容');
  value = value.replace(/=+$/, '');
  if (value.length % 4 === 1) throw new Error('无效的 base64 内容');

  const bytes = [];
  let buffer = 0;
  let bits = 0;
  for (const char of value) {
    const digit = TABLE.indexOf(char);
    if (digit < 0) throw new Error('无效的 base64 内容');
    buffer = (buffer << 6) | digit;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }

  let output = '';
  for (let i = 0; i < bytes.length;) {
    const first = bytes[i++];
    if (first < 0x80) {
      output += String.fromCharCode(first);
      continue;
    }
    let count;
    let codePoint;
    if ((first & 0xe0) === 0xc0) { count = 1; codePoint = first & 0x1f; }
    else if ((first & 0xf0) === 0xe0) { count = 2; codePoint = first & 0x0f; }
    else if ((first & 0xf8) === 0xf0) { count = 3; codePoint = first & 0x07; }
    else throw new Error('授权文件不是有效的 UTF-8');
    if (i + count > bytes.length) throw new Error('授权文件不是有效的 UTF-8');
    for (let j = 0; j < count; j++) {
      const next = bytes[i++];
      if ((next & 0xc0) !== 0x80) throw new Error('授权文件不是有效的 UTF-8');
      codePoint = (codePoint << 6) | (next & 0x3f);
    }
    if (codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
      throw new Error('授权文件不是有效的 UTF-8');
    }
    output += String.fromCodePoint(codePoint);
  }
  return output.charCodeAt(0) === 0xfeff ? output.slice(1) : output;
}

module.exports = { decodeBase64Utf8 };
