/* Puts built installers on the public releases page (.github/workflows/release.yml, release-desktop.yml).
   It runs in a job of its own, the only kind that is given the token for that page: no npm package runs there,
   so a bad one in the build can't take the token. Needs only Node and the `gh` command.
     node scripts/publish-release.js <windows|mac|linux|android> <folder with the built files>
   - Only the files that belong to that system and version are published; anything else in the folder is left out.
   - What installed copies read to update (latest*.yml) must be for this version and match the installers beside it,
     and goes up last, so no copy is told of a version whose files aren't there yet.
   - A file that is already on the release is never replaced: a re-run adds only what is missing. */
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const hash = (algorithm, file, as) => crypto.createHash(algorithm).update(fs.readFileSync(file)).digest(as);

/* {installers: must be there, extras: published when there, feed: what installed copies read (or null)} */
function filesFor(platform, version) {
  const R = 'Romulus-' + version;
  if (platform === 'windows') return { installers: [`Romulus-Setup-${version}.exe`], extras: [`Romulus-Setup-${version}.exe.blockmap`], feed: 'latest.yml' };
  if (platform === 'mac') {
    const installers = [`${R}-arm64.dmg`, `${R}.dmg`, `${R}-arm64-mac.zip`, `${R}-mac.zip`];
    return { installers, extras: installers.map((f) => f + '.blockmap'), feed: 'latest-mac.yml' };
  }
  if (platform === 'linux') return { installers: [`${R}.AppImage`, `${R}-amd64.deb`], extras: [], feed: 'latest-linux.yml' };
  if (platform === 'android') return { installers: [`${R}.apk`], extras: [], feed: null };
  throw new Error('Not a system this publishes for: ' + platform);
}

/* What is wrong with an update feed, or '' when it is for this version and every installer in it is the one here. */
function feedProblem(text, version, dir, allowed) {
  if (!new RegExp(`^version: ['"]?${version.replace(/\./g, '\\.')}['"]?\\s*$`, 'm').test(text)) return 'it is not for ' + version;
  const listed = [...text.matchAll(/^\s+- url: (\S+)\s*\n\s+sha512: (\S+)/gm)];
  if (!listed.length) return 'it lists no files';
  for (const [, name, sha512] of listed) {
    if (!allowed.includes(name)) return 'it names a file that is not published: ' + name;
    if (hash('sha512', path.join(dir, name), 'base64') !== sha512) return `${name} is not the file it describes`;
  }
  const main = /^path: (\S+)\s*$/m.exec(text);
  if (main && !allowed.includes(main[1])) return 'it points to a file that is not published: ' + main[1];
  return '';
}

/* o: {platform, dir, version, repo, gh(args) -> text, wait(ms), log, tries} → 'published' | 'already there' */
function publish(o) {
  const { platform, dir, version, repo, gh, log } = o;
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Not a version: ' + version);
  const want = filesFor(platform, version), tag = 'v' + version;
  const here = fs.readdirSync(dir);
  const absent = want.installers.concat(want.feed || []).filter((f) => !here.includes(f));
  if (absent.length) throw new Error('Not built: ' + absent.join(', ') + '; nothing published');
  const ours = want.installers.concat(want.extras.filter((f) => here.includes(f)));
  const left = here.filter((f) => !ours.includes(f) && f !== want.feed);
  if (left.length) log('left out: ' + left.join(', '));
  if (want.feed) {
    const bad = feedProblem(fs.readFileSync(path.join(dir, want.feed), 'utf8'), version, dir, want.installers);
    if (bad) throw new Error(`${want.feed}: ${bad}; nothing published`);
  }
  const sums = `SHA256SUMS-${platform}.txt`;
  fs.writeFileSync(path.join(dir, sums), want.installers.map((f) => `${hash('sha256', path.join(dir, f), 'hex')}  ${f}\n`).join(''));
  log(fs.readFileSync(path.join(dir, sums), 'utf8'));
  const files = ours.concat(sums);
  if (platform === 'android') { // the same file under a fixed name: what Get set up's QR code opens
    fs.copyFileSync(path.join(dir, want.installers[0]), path.join(dir, 'Romulus.apk'));
    files.push('Romulus.apk');
  }

  const release = findRelease(o, tag);
  const there = new Map(JSON.parse(gh(['api', `repos/${repo}/releases/${release}/assets?per_page=100`])).map((a) => [a.name, a.digest || '']));
  const missing = files.concat(want.feed || []).filter((f) => !there.has(f));
  if (!missing.length) { log(`${tag} already has every ${platform} file: nothing uploaded`); return 'already there'; }
  // files of two different builds must not mix: the feed and the checksums would not match the installers
  const other = files.filter((f) => there.get(f) && there.get(f) !== 'sha256:' + hash('sha256', path.join(dir, f), 'hex'));
  if (other.length) {
    if (want.installers.concat(want.feed || []).every((f) => there.has(f))) {
      log(`${tag} already has the ${platform} files of another build: left as they are`);
      return 'already there';
    }
    throw new Error(`${tag} has files of another ${platform} build (${other.join(', ')}); release a new version instead`);
  }
  const upload = (names) => { if (names.length) gh(['release', 'upload', tag, '--repo', repo, ...names.map((f) => path.join(dir, f))]); };
  upload(missing.filter((f) => f !== want.feed));
  upload(missing.filter((f) => f === want.feed));
  log(`${tag}: ${missing.join(', ')}`);
  return 'published';
}

/* The release's id. The first computer build to finish makes the release. The phone's waits for that, so that
   computers aren't sent to a release with nothing for them. */
function findRelease({ platform, repo, gh, log, wait, version, tries = 80 }, tag) {
  const look = () => {
    try { return JSON.parse(gh(['api', `repos/${repo}/releases/tags/${tag}`])).id; }
    catch (e) { if (/HTTP 404/.test(e.message + (e.stderr || ''))) return null; throw e; }
  };
  let id = look();
  if (platform === 'android') {
    for (let i = 1; !id && i < tries; i++) { if (i === 1) log(`waiting for a computer build to make ${tag}`); wait(30 * 1000); id = look(); }
    if (!id) throw new Error(`release ${tag} never appeared: no computer build was published`);
    return id;
  }
  if (id) return id;
  try { gh(['release', 'create', tag, '--repo', repo, '--title', version, '--notes', '']); }
  catch (e) { id = look(); if (!id) throw e; return id; } // another system's job made it at the same moment
  id = look();
  if (!id) throw new Error(`release ${tag} was made but can't be found`);
  return id;
}

if (require.main === module) {
  const [platform, dir] = process.argv.slice(2);
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  const { owner, repo } = pkg.build.publish;
  try {
    if (!process.env.GH_TOKEN) throw new Error('RELEASES_TOKEN secret is not set');
    if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== 'v' + pkg.version) throw new Error(`the tag ${process.env.GITHUB_REF_NAME} is not the version in package.json (${pkg.version})`);
    publish({
      platform, dir, version: pkg.version, repo: owner + '/' + repo, log: console.log,
      gh: (args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 1e8 }),
      wait: (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
    });
  } catch (e) { console.log('::error::' + e.message); process.exit(1); }
}

module.exports = { filesFor, feedProblem, publish };
