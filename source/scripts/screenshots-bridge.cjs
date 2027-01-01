/* The same fixed answers in both apps, so a screenshot does not depend on this computer. */
const answers = { platform: 'linux', cliCheck: { found: true, version: 'arduino-cli 1.0', hasAvr: true }, describePorts: [],
  nativeSerialPorts: { ok: true, ports: [] }, uiInfo: { build: 1, bundled: 1, external: false } };
window.uno = new Proxy({}, { get: (_, name) => name === 'platform' ? answers.platform : name === 'onNativeSerial' ? () => () => {} : async () => answers[name] ?? null });
