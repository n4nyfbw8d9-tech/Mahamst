// Streams a reply, pulls out [[tags]] and hands over speech sentence by sentence.
export function createParser({ onSentence, onTag }) {
  let buffer = '', sentence = '', spoken = '';
  const flushSentence = () => {
    const s = sentence.trim();
    sentence = '';
    if (s) onSentence(s);
  };
  const emit = (text) => {
    for (const ch of text) {
      sentence += ch;
      spoken += ch;
      // cut at sentence ends so the voice can start early
      if (/\s/.test(ch) && /[.!?؟…]\s$/.test(sentence) && sentence.length > 8) flushSentence();
    }
  };
  return {
    push(chunk) {
      buffer += chunk;
      for (;;) {
        const open = buffer.indexOf('[[');
        if (open < 0) {
          const keep = buffer.endsWith('[') ? 1 : 0;
          emit(buffer.slice(0, buffer.length - keep));
          buffer = buffer.slice(buffer.length - keep);
          return;
        }
        emit(buffer.slice(0, open));
        const close = buffer.indexOf(']]', open);
        if (close < 0) { buffer = buffer.slice(open); return; }
        const [key, ...rest] = buffer.slice(open + 2, close).split(':');
        onTag(key.trim().toLowerCase(), rest.join(':').trim());
        buffer = buffer.slice(close + 2);
      }
    },
    end() {
      if (!buffer.startsWith('[[')) emit(buffer);
      buffer = '';
      flushSentence();
      return spoken.trim();
    },
    get text() { return spoken.trim(); },
  };
}

export async function streamChat(body, passcode, signal, parser) {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-passcode': passcode },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Server error ${res.status}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    parser.push(decoder.decode(value, { stream: true }));
  }
  return parser.end();
}
