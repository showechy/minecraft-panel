import fs from 'node:fs';
import path from 'node:path';

// Simple JSON-file persistence. Small scale, atomic-ish writes.
export class DB {
  constructor(file, defaults) {
    this.file = file;
    this.data = structuredClone(defaults);
    this._timer = null;
    this._load();
  }

  _load() {
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      this.data = { ...this.data, ...JSON.parse(raw) };
    } catch {
      /* first run */
    }
  }

  save() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, this.file);
    }, 50);
  }

  flushSync() {
    clearTimeout(this._timer);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2));
  }
}
