// Stand-in for @tauri-apps/api/core in tests: the desktop shell's password-store commands, kept in memory.
export const secrets = new Map();
export const settings = { storage: "keychain", failWrites: false, /** names whose removal fails, like a locked password store */ failDeletes: new Set() };
/** What the app said about each removal: the key name and whether it believed the key was in the store. */
export const deletions = [];

/** Folio AI on this computer, in memory: what the desktop app was asked to do, and what it answers. */
export const onDevice = {
  /** Every command the app sent, in order: { command, args }. */
  calls: [],
  /** Where the pretend engine "listens". */
  engine: { baseUrl: "http://127.0.0.1:49321/v1", apiKey: "engine-run-password-0123456789" },
  failStart: null,
  pdf: { text: "[Page 1]\nQuarterly report", pages: 1, cut: false },
};

/** The one-time listener for Google's answer: what the app started, and what the "browser" sends back. */
export const loopback = { port: 49999, states: [], answer: { code: "google-code-1", error: null } };

const label = id => (id === "folio-ai-lite" ? "Folio AI Lite" : "Folio AI");

export async function invoke(command, args = {}) {
  if (command.startsWith("ondevice_")) {
    onDevice.calls.push({ command, args });
    if (command === "ondevice_start") {
      if (onDevice.failStart) throw new Error(onDevice.failStart);
      return { ...onDevice.engine, model: args.modelId };
    }
    if (command === "ondevice_pdf_text") return onDevice.pdf;
    if (command === "ondevice_status") {
      return {
        device: { os: "linux", arch: "x86_64", platform: "linux-x64", ramGb: 16, cpuCores: 8, freeDiskGb: 100 },
        supported: true, engineInstalled: true, installing: false, runningModel: null,
        models: ["folio-ai", "folio-ai-lite"].map(id => ({ id, label: label(id), installed: true, ready: true, vision: id === "folio-ai", contextSize: 8192, minRamGb: 4, downloadBytes: 0, tooSmall: null })),
      };
    }
    return null;
  }
  if (command === "google_loopback_start") {
    loopback.states.push(args.state);
    return loopback.port;
  }
  if (command === "google_loopback_wait") return { ...loopback.answer };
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
