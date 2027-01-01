/* Writes latest-linux.yml, which Beta 20 and older read to update themselves: update-file.cjs <folder> <version> */
const { createHash } = require('crypto');
const fs = require('fs');
const path = require('path');
const [folder, version] = process.argv.slice(2);
const files = ['IDE-beta-linux-x86_64.AppImage', 'IDE-beta-linux-amd64.deb', 'IDE-beta-linux-x86_64.rpm'].map(name => {
  const data = fs.readFileSync(path.join(folder, name));
  return { name, size: data.length, sha512: createHash('sha512').update(data).digest('base64') };
});
fs.writeFileSync(path.join(folder, 'latest-linux.yml'), [`version: ${version}`, 'files:',
  ...files.flatMap(file => [`  - url: ${file.name}`, `    sha512: ${file.sha512}`, `    size: ${file.size}`]),
  `path: ${files[0].name}`, `sha512: ${files[0].sha512}`, `releaseDate: '${new Date().toISOString()}'`, ''].join('\n'));
