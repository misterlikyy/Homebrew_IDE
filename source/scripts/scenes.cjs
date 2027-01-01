/* Every screen of the app as steps that run in the page. The Electron and Rust versions are
   photographed with the same list, so their screenshots can be compared one to one. */
const SKETCH = `// Blink and report
const int ledPin = 13;

void setup() {
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  digitalWrite(ledPin, HIGH);
  delay(500);
  Serial.println("VAL:light:512");
}
`;
const START = `(async () => {
  const still = document.createElement('style');
  still.textContent = '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}';
  document.head.append(still);
  await document.fonts.ready;
})()`;
const PROJECT = `(async () => {
  document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
  const value = newWorkspace('Demo project', 2);
  value.files[0].text = ${JSON.stringify(SKETCH)};
  value.circuit = { parts: [] };
  replaceWorkspace(value, '');
  applyWorkspaceViews(['code', 'dash', 'board', 'mon', 'log']);
  addPart('led');
  ['STEP:1:Read:Reading the sensor', 'VAL:light:512', 'VAL:temp:21.5', 'STEP:2:Blink:Switching the light', 'hello from the board'].forEach(line => onLine(line));
})()`;
const close = "closeMenu(); document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());";
const scenes = [
  ['welcome', ''],
  ['code', PROJECT + ".then(() => show('code'))"],
  ...['dash', 'board', 'mon', 'log'].map(view => [view, `show('${view}')`]),
  ...['file', 'edit', 'view', 'run', 'tools', 'window', 'help'].map(name => ['menu-' + name, `show('code'); openMenu('${name}')`]),
  ['new-file', close + 'openNewFile()'],
  ['confirm', close + "void askConfirm('Replace the open project?', 'Replace')"],
  ['message', close + "const text = document.createElement('p'); text.textContent = 'Everything is ready.'; showInfo('Message', text)"],
  ['windows', close + 'openWindowsDialog()'],
  ['port-picker', close + 'void pickDevice(true)'],
  ['share', close + "document.querySelector('#shareProject').click()"],
  ['problems', close + "setPanel('problems')"]
];
/* A linked window, photographed while the window above is still open. */
module.exports = { START, scenes, linked: { name: 'visualization', query: { ws: '2', view: 'proj', owner: '1' } } };
