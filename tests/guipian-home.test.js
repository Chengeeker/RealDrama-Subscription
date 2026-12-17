const assert = require('node:assert/strict');
const vm = require('node:vm');
const pkg = require('../sources/guipian.json');
const host = 'https://www.guipianw.org';
const source = 'guipian-home';
const home = pkg.children.find(child => child.id === source);
const original = pkg.children.find(child => child.id === 'guipian');
assert.deepEqual(home.domains, ['www.guipianw.org']);
assert.deepEqual(original.domains, ['guipianwu.com']);
const link = (id, line, ep, text) => ({attributes: {href: '/play/' + id + '-' + line + '-' + ep + '.html'}, text});
const api = vm.createContext({htmlSelect: (_, selector) => {
  if (selector === 'h2.hl-dc-title') return [{text: 'Example'}];
  if (selector === 'a.hl-play-btn') return [link(28, 3, 1, '立即播放')];
  if (selector.startsWith('a[href')) return [link(28, 3, 1, '立即播放'), link(28, 2, 1, 'A'), link(28, 3, 1, 'B'), link(29, 1, 1, 'C')];
  return [{attributes: {href: '/nv/28.html', title: 'Example'}}];
}});
vm.runInContext(home.program, api);
const call = (action, payload) => api.execute(action, {source, ...payload}, {});
let flow = call('catalog', {category: 'all', page: 2});
assert.equal(flow.next().value.url, host + '/vodshow/3--------2---.html');
const page = flow.next({status: 200, text: '/vodshow/3--------3---.html'}).value;
assert.equal(page.hasMore, true);
const drama = page.items[0];
assert.equal(drama.id, 'guipian-home:28');
assert.throws(() => call('detail', {drama: {...drama, source: 'guipian'}}).next());
flow = call('detail', {drama});
assert.equal(flow.next().value.url, host + '/nv/28.html');
const {chapters} = flow.next({status: 200, text: 'detail'}).value;
assert.equal(chapters.length, 1);
const chapter = chapters[0];
assert.equal(chapter.title, 'B');
assert.throws(() => call('resolve', {drama, chapter: {...chapter, pageURL: 'https://guipianwu.com/play/28-3-1.html'}}).next());
const resolve = changes => {
  const task = call('resolve', {drama, chapter});
  assert.equal(task.next().value.url, host + '/play/28-3-1.html');
  const player = {flag: 'play', id: '28', sid: 3, nid: 1, encrypt: 0, url: 'https://example.org/list.m3u8', ...changes};
  return task.next({status: 200, text: 'var player_aaaa=' + JSON.stringify(player)}).value;
};
assert.equal(resolve({}).url, 'https://example.org/list.m3u8');
for (const row of [{id: 1}, {sid: 1}, {nid: 2}, {encrypt: 1}, {trysee: 1}, {points: 1}, {url: 'http://example.org/1.m3u8'}]) {
  assert.throws(() => resolve(row));
}
console.log('Separate source IDs, episode lines and playback checks passed');
