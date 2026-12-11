const { copyFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');

const dependency = join(__dirname, '..', 'node_modules', 'expo-nearby-connections');
const { version } = require(join(dependency, 'package.json'));
const target = join(dependency, 'android', 'fix-prefab.gradle');

if (version === '1.1.1' && !existsSync(target)) {
  copyFileSync(join(__dirname, 'nearby-connections-fix-prefab.gradle'), target);
}
