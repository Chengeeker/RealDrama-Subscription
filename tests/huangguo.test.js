const assert = require('node:assert/strict');
const vm = require('node:vm');
const pkg = require('../sources/huangguo.json');
const source = 'huangguoai';
const drama = {id: source + ':42', source, sourceId: '42'};
const api = vm.createContext({});
vm.runInContext(pkg.program, api);
const reply = data => ({status: 200, text: JSON.stringify({status: 1, data})});
let task = api.execute('detail', {source, drama}, {});
assert.equal(task.next().value.url, 'https://huangguoai.com/api/videos/42');
let result = task.next(reply({id: 42, title: 'Sample', episodes: [2, 1, 2, -1].map(ep_num => ({ep_num}))})).value;
assert.deepEqual(Array.from(result.chapters, ep => ep.currentEpisode), [1, 2]);
const chapter = result.chapters[1];
const resolve = data => {
  const task = api.execute('resolve', {source, drama, chapter}, {});
  const req = task.next().value;
  assert.equal(req.method, 'POST');
  assert.equal(req.url, 'https://huangguoai.com/api/videos/42/episodes/2/playback');
  return task.next(reply(data)).value;
};
const main = 'https://example.org/main.m3u8';
assert.equal(resolve({id: 42, ep: 2, streams: {main}}).url, main);
assert.throws(() => resolve({id: 42, ep: 1, streams: {main}}));
assert.throws(() => resolve({id: 43, ep: 2, streams: {main}}));
assert.throws(() => resolve({id: 42, ep: 2, streams: {preview: main}}));
assert.throws(() => api.execute('resolve', {source, drama, chapter: {...chapter, currentEpisode: 1}}, {}).next());
assert.match(api.execute('detail', {source, drama: {sourceId: 'abc'}}, {}).next().value.url, /\/detail\/abc\/$/);
const video = pkg.children.find(s => s.id === 'huangguo-video');
const context = vm.createContext({
  resolveURL: (base, href) => new URL(href, base).href,
  htmlSelect: (body, selector) => {
    if (selector === '.series-ep-grid a[href*="/video/"]' && body === 'current')
      return [{attributes: {href: '/video/current'}, text: '第1集'}];
    if (selector === 'article.video-card a[href*="/video/"]')
      return [{attributes: {href: '/video/old'}, text: '第1集'}];
    return [];
  }
});
vm.runInContext(video.program || pkg.program, context);
for (const text of ['current', 'old']) {
  task = context.execute('detail', {source: video.id, drama: {id: video.id + ':series/a', sourceId: 'series/a'}}, {});
  task.next();
  const chapters = task.next({status: 200, text}).value.chapters;
  assert.equal(chapters.length, 1);
  assert.equal(chapters[0].pageUrl, 'https://huangguo.video/video/' + text);
}
console.log('Huangguo episode identity and both video layouts passed');
