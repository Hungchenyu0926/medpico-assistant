const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const CACHE_DIR = path.join(__dirname, "..", ".cache");

function ensureDir() {
  if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
  }
}

function hashKey(input) {
  return crypto.createHash("sha1").update(String(input)).digest("hex");
}

function createCache({ namespace, ttlMs = 6 * 60 * 60 * 1000, maxEntries = 500, persist = true }) {
  const map = new Map();
  const filePath = path.join(CACHE_DIR, `${namespace}.json`);
  let saveTimer;

  function load() {
    if (!persist) return;
    try {
      ensureDir();
      if (!fs.existsSync(filePath)) return;
      const raw = fs.readFileSync(filePath, "utf8");
      const data = JSON.parse(raw);
      const now = Date.now();
      (data.entries || []).forEach((entry) => {
        if (!entry || !entry.key) return;
        if (entry.expiresAt && entry.expiresAt < now) return;
        map.set(entry.key, entry);
      });
    } catch (err) {
      // Ignore cache load errors.
    }
  }

  function scheduleSave() {
    if (!persist) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => save(), 300);
  }

  function save() {
    if (!persist) return;
    try {
      ensureDir();
      const entries = Array.from(map.values());
      fs.writeFileSync(filePath, JSON.stringify({ entries }, null, 2), "utf8");
    } catch (err) {
      // Ignore cache save errors.
    }
  }

  function sweep() {
    const now = Date.now();
    let changed = false;
    for (const [key, entry] of map.entries()) {
      if (entry.expiresAt && entry.expiresAt < now) {
        map.delete(key);
        changed = true;
      }
    }
    if (map.size > maxEntries) {
      const sorted = Array.from(map.values()).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      const removeCount = map.size - maxEntries;
      sorted.slice(0, removeCount).forEach((entry) => {
        map.delete(entry.key);
      });
      changed = true;
    }
    if (changed) scheduleSave();
  }

  function get(key, options = {}) {
    const entry = map.get(key);
    if (!entry) return null;
    const now = Date.now();
    if (entry.expiresAt && entry.expiresAt < now) {
      if (options.allowExpired) return entry.value;
      map.delete(key);
      scheduleSave();
      return null;
    }
    return entry.value;
  }

  function set(key, value, ttlOverrideMs) {
    const now = Date.now();
    const entry = {
      key,
      value,
      createdAt: now,
      expiresAt: now + (ttlOverrideMs || ttlMs),
    };
    map.set(key, entry);
    sweep();
    scheduleSave();
  }

  function clear() {
    map.clear();
    scheduleSave();
  }

  load();

  return {
    get,
    set,
    sweep,
    clear,
    size: () => map.size,
  };
}

module.exports = {
  createCache,
  hashKey,
};
