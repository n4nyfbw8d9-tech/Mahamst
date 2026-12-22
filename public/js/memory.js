// Persistent memory, stored on the phone in IndexedDB.
const empty = () => ({ name: '', facts: [], history: [], sessions: 0, lastSeen: 0 });

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('hamster', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export class Memory {
  data = empty();
  persistent = true;

  async load() {
    try {
      this.db = await open();
      const saved = await new Promise((resolve, reject) => {
        const req = this.db.transaction('kv').objectStore('kv').get('memory');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      this.data = { ...empty(), ...saved };
      navigator.storage?.persist?.().catch(() => {});
    } catch {
      this.persistent = false; // private browsing: memory lasts until the tab closes
    }
  }

  save() {
    try { this.db?.transaction('kv', 'readwrite').objectStore('kv').put(this.data, 'memory'); }
    catch { this.persistent = false; }
  }

  remember(text) {
    const fact = text.trim().slice(0, 200);
    if (!fact || this.data.facts.some((f) => f.text.toLowerCase() === fact.toLowerCase())) return;
    this.data.facts.push({ id: Date.now() + Math.random(), text: fact, at: Date.now() });
    this.data.facts = this.data.facts.slice(-100);
    this.save();
  }

  addTurn(role, content) {
    if (!content.trim()) return;
    this.data.history.push({ role, content: content.slice(0, 1000) });
    this.data.history = this.data.history.slice(-30);
    this.save();
  }

  forget(id) { this.data.facts = this.data.facts.filter((f) => f.id !== id); this.save(); }
  clearHistory() { this.data.history = []; this.save(); }
  wipe() { this.data = empty(); this.save(); }
}
