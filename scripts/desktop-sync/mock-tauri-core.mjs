// Stand-in for @tauri-apps/api/core in tests: the desktop shell's password-store commands, kept in memory.
export const secrets = new Map();
export const settings = { storage: "keychain", failWrites: false, /** names whose removal fails, like a locked password store */ failDeletes: new Set() };
/** What the app said about each removal: the key name and whether it believed the key was in the store. */
export const deletions = [];

export async function invoke(command, args = {}) {
  if (command === "ai_secret_set") {
    if (settings.failWrites) throw new Error("The password store refused to save the key.");
    secrets.set(args.name, args.value);
    return settings.storage;
  }
  if (command === "ai_secret_get") {
    return secrets.has(args.name) ? { value: secrets.get(args.name), storage: settings.storage } : null;
  }
  if (command === "ai_secret_delete") {
    deletions.push({ name: args.name, inStore: args.inStore });
    if (settings.failDeletes.has(args.name)) throw new Error("Folio could not remove the saved key from this computer.");
    secrets.delete(args.name);
    return null;
  }
  throw new Error(`Unexpected command in test: ${command}`);
}
