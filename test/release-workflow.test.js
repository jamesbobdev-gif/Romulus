// The token that can change the releases page must never sit in a job that runs npm packages: any one of the
// hundreds the build uses could read it there. This reads the workflow files as text (no YAML package needed).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', '.github', 'workflows');
function jobsOf(file) {
  const text = fs.readFileSync(path.join(DIR, file), 'utf8').replace(/\r\n/g, '\n').replace(/^\s*#.*$/gm, '');
  return text.slice(text.indexOf('\njobs:\n') + 6).split(/\n(?= {2}[\w-]+:\n)/).filter((j) => /^ {2}[\w-]+:/.test(j)).map((j) => ({ file, name: /[\w-]+/.exec(j)[0], text: j }));
}
const jobs = fs.readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f)).flatMap(jobsOf);
const calls = (j) => /^ {4}uses: \.\/\.github\/workflows\//m.test(j.text); // hands it to a workflow checked here too
const holds = jobs.filter((j) => j.text.includes('RELEASES_TOKEN') && !calls(j));

test('no job with the releases token runs npm packages', () => {
  assert.deepEqual(holds.map((j) => j.name).sort(), ['android-publish', 'publish', 'token']);
  for (const j of holds) {
    assert.doesNotMatch(j.text, /\b(npm|npx|yarn|pnpm|gradlew|electron-builder|setup-node|cache)\b/, `${j.file}: ${j.name}`);
    assert.match(j.text, /^ {4}environment: release$/m, `${j.file}: ${j.name}`);
  }
});

test('no job is handed every secret at once', () => {
  for (const j of jobs) assert.doesNotMatch(j.text, /secrets: inherit|toJSON\(\s*secrets/i, `${j.file}: ${j.name}`);
});

test('the release builds publish nothing and run no install scripts', () => {
  const builds = jobs.filter((j) => /^release/.test(j.file) && /npm ci/.test(j.text));
  assert.deepEqual(builds.map((j) => j.name).sort(), ['android', 'build', 'ios']);
  for (const j of builds) {
    assert.doesNotMatch(j.text, /npm ci(?! --ignore-scripts)/, j.name);
    for (const [line] of j.text.matchAll(/^.*npx electron-builder.*$/gm)) assert.match(line, /--publish never/);
  }
});
