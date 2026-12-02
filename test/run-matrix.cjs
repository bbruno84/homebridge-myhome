const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
const frameworkRoot = process.env.MYHOME_TEST_FRAMEWORK_ROOT || root;
for (const name of ['homebridge1', 'homebridge2']) {
  let directory = path.dirname(require.resolve(name, { paths: [frameworkRoot] }));
  while (!fs.existsSync(path.join(directory, 'package.json'))) {
    const parent = path.dirname(directory);
    if (parent === directory) throw new Error(`Cannot locate ${name} package directory`);
    directory = parent;
  }
  const result = spawnSync(process.execPath, [path.join(__dirname, 'compatibility.mjs'), directory], { stdio: 'inherit', timeout: 30000 });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
