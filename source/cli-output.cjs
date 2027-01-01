const { StringDecoder } = require('string_decoder');

/* Turns process output into whole lines. Chunks can end in the middle of a line or a character,
   and half a compiler message would never be recognised in the Problems list. */
function lineReader(onLine) {
  const decoder = new StringDecoder('utf8'); let rest = '';
  const take = text => {
    const lines = (rest + text).split(/[\r\n]+/);
    rest = lines.pop();
    if (onLine) lines.filter(Boolean).forEach(line => onLine(line));
    return text;
  };
  return {
    push: data => take(decoder.write(data)),
    end: () => { const text = take(decoder.end()); if (rest && onLine) onLine(rest); rest = ''; return text; }
  };
}

module.exports = { lineReader };
