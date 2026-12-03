// Stores the user's search API key encrypted with the OS keychain (Electron safeStorage).
// The key never goes back to the renderer: only the main process and local server read it.
const { existsSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const maxKeyLength = 200;

function createSearchKeyStore({ safeStorage, directory }) {
  const file = () => path.join(directory(), "search-key.bin");
  return {
    readKey() {
      try {
        if (!existsSync(file()) || !safeStorage.isEncryptionAvailable()) return "";
        return safeStorage.decryptString(readFileSync(file())).trim();
      } catch {
        return "";
      }
    },
    saveKey(value) {
      const key = typeof value === "string" ? value.trim() : "";
      if (!key || key.length > maxKeyLength || /\s/.test(key)) return false;
      // Never fall back to plain text when the OS cannot encrypt.
      if (!safeStorage.isEncryptionAvailable()) return false;
      writeFileSync(file(), safeStorage.encryptString(key), { mode: 0o600 });
      return true;
    },
    clearKey() {
      rmSync(file(), { force: true });
      return true;
    },
    hasKey() {
      return this.readKey() !== "";
    },
  };
}

module.exports = { createSearchKeyStore, maxKeyLength };
