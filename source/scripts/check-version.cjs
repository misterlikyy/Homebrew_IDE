// Stops a release whose version is not newer than the published one: installed apps would never see it.
const semver = require('semver');
function problem(version, commit, notes) {
  const published = notes.match(/^IDE-beta (\S+)/)?.[1];
  const builtFrom = notes.match(/Built from commit ([0-9a-f]{40})/)?.[1];
  if (!published || builtFrom === commit || semver.gt(version, published)) return null;
  return 'Version ' + version + ' is not newer than the published ' + published + '. Raise "version" in source/package.json and source/package-lock.json (run "npm version prerelease --no-git-tag-version" in source).';
}
if (require.main === module) {
  const error = problem(require('../package.json').version, process.env.GITHUB_SHA, process.env.PUBLISHED_NOTES || '');
  if (error) { console.error('::error::' + error); process.exit(1); }
  console.log('Version is ready to publish.');
}
module.exports = { problem };
