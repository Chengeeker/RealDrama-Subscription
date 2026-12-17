const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const ids = new Set();
for (const entry of require('../subscription.json').sources) {
  assert.equal(entry.url, 'sources/' + entry.id + '.json');
  const bytes = fs.readFileSync(path.join(root, entry.url));
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), entry.sha256, entry.id);
  const pkg = JSON.parse(bytes);
  for (const field of ['id', 'version', 'domains', 'credentialDomains', 'capabilities']) {
    assert.deepEqual(pkg[field], entry[field]);
  }
  for (const child of pkg.children || [pkg]) {
    assert(!ids.has(child.id), child.id);
    ids.add(child.id);
    assert(child.domains.every(host => pkg.domains.includes(host)));
    assert(child.credentialDomains.every(host => child.domains.includes(host)));
    const script = new vm.Script(child.program || pkg.program, {filename: child.id + '.js'});
    const context = vm.createContext({});
    script.runInContext(context, {timeout: 1000});
    assert.equal(typeof context.sourceExecute, 'function', child.id);
  }
}
console.log('Catalog digests and program loading passed for', ids.size, 'sources');
