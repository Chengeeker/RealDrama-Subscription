const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const context = {base64encode: (value) => Buffer.from(value).toString("base64")};
vm.createContext(context);
vm.runInContext([
  fs.readFileSync(path.join(__dirname, "..", "programs", "sdk.js"), "utf8"),
  fs.readFileSync(path.join(__dirname, "..", "programs", "hongguo.js"), "utf8"),
  fs.readFileSync(path.join(__dirname, "..", "programs", "hongguo-web.js"), "utf8"),
  "globalThis.__hgRouter = hgRouter;",
].join("\n"), context);

const body = (loaderData) => `window._ROUTER_DATA = ${JSON.stringify({loaderData})};`;
const parsed = context.__hgRouter(body({
  category_layout: null,
  "category_$": {recommendList: Array.from({length: 24}, (_, index) => ({series_id: String(index + 1)}))},
}), ["category_page", "category_"]);
assert.strictEqual(parsed.recommendList.length, 24);

const parsedWithObjectLayout = context.__hgRouter(body({
  category_layout: {shell: true},
  "category_$": {recommendList: [{series_id: "1"}]},
}), ["category_page", "category_"]);
assert.strictEqual(parsedWithObjectLayout.recommendList[0].series_id, "1");
console.log("hongguo web router checks passed");

context.hgApp = function* () { throw new Error("App API unavailable"); };
for (const [category, slug] of [["short_play", "real-drama"], ["comic_series", "comic-drama"], ["ai_series", "ai-drama"]]) {
  for (const page of [1, 2]) {
    const generator = context.sourceExecute("catalog", {category, page}, {});
    const request = generator.next();
    assert.strictEqual(request.value.url, `https://hongguoduanju.com/category/${slug}${page > 1 ? `?page=${page}` : ""}`);
    const result = generator.next({status: 200, text: body({category_layout: null, "category_$": {
      recommendList: [{series_id: "123", series_name: "Synthetic"}],
      pagination: {totalPages: 3},
    }})});
    assert.strictEqual(result.done, true);
    assert.strictEqual(result.value.items[0].sourceId, "123");
    assert.strictEqual(result.value.page, page);
    assert.strictEqual(result.value.hasMore, true);
  }
}
console.log("hongguo catalog fallback request checks passed");

function resolveWeb(overrides = {}) {
  const generator = context.sourceExecute("resolve", {
    drama: {sourceId: "123456"}, chapter: {videoId: "654321"},
  }, {});
  assert.strictEqual(generator.next().value.url, "https://hongguoduanju.com/player/123456/654321");
  const step = generator.next({status: 200, text: body({
    player_layout: null,
    "player_(series_id)/(vid)/layout": null,
    "player_(series_id)/(vid)/page": {
      series_id: "123456", vid: "654321",
      publicVideoSeo: {available: true, seriesId: "123456", itemId: "654321"},
      ...overrides,
    },
  })});
  return {generator, step};
}
const flow = resolveWeb();
assert.strictEqual(flow.step.done, false);
assert.strictEqual(flow.step.value.url, "https://hongguoduanju.com/api/video/protected/fallback-play-info");
assert.strictEqual(flow.step.value.method, "POST");
assert.strictEqual(JSON.parse(flow.step.value.body).item_id, "654321");
const resolved = flow.generator.next({status: 200, text: JSON.stringify({
  main_url: "https://media.example/full-episode.mp4", base_resp: {StatusCode: 0},
})});
assert.strictEqual(resolved.done, true);
assert.strictEqual(resolved.value.url, "https://media.example/full-episode.mp4");

for (const status of [401, 403, 429]) {
  const rejected = resolveWeb();
  assert.throws(() => rejected.generator.next({status, text: ""}),
    (error) => error.sourceError === "http" && error.httpStatus === status);
}
for (const response of [
  {status: 200, text: '{"main_url":"https://media.example/rejected.mp4","base_resp":{"StatusCode":1}}'},
  {status: 200, text: '{"main_url":"https://media.example/video/public/preview.mp4","base_resp":{"StatusCode":0}}'},
]) {
  const rejected = resolveWeb();
  const fallback = rejected.generator.next(response);
  assert.strictEqual(fallback.done, false);
  assert.ok(fallback.value.url.startsWith("https://djapi.999888456.xyz/api/hongguo/play?"));
  assert.throws(() => rejected.generator.next({status: 403, text: ""}),
    (error) => error.sourceError === "http" && error.httpStatus === 403);
}
const legacy = resolveWeb({video_player_info: {main_url: "https://media.example/existing.mp4"}});
assert.strictEqual(legacy.step.done, true);
assert.strictEqual(legacy.step.value.url, "https://media.example/existing.mp4");

const publicId = "v1_abcdefghijklmnop";
const chapter = {videoId: "654321", currentEpisode: 4};
const input = {drama: {sourceId: "123456"}, chapter};
function webDetail(overrides = {}) {
  return {status: 200, text: body({"detail_page": {seriesDetail: {
    series_id: "123456", accessible_episode_cnt: 4, vid_list: ["1", "2", "3", publicId], ...overrides,
  }}})};
}
function recover() {
  const generator = context.sourceExecute("resolve", input, {});
  assert.strictEqual(generator.next().value.url, "https://hongguoduanju.com/player/123456/654321");
  assert.strictEqual(generator.next({status: 404, text: ""}).value.url, "https://hongguoduanju.com/detail?series_id=123456");
  return generator;
}
const recovered = recover();
assert.strictEqual(recovered.next(webDetail()).value.url, "https://hongguoduanju.com/player/123456/" + publicId);
const publicPage = {status: 200, text: body({"player_page": {series_id: "123456", vid: publicId}})};
assert.strictEqual(JSON.parse(recovered.next(publicPage).value.body).item_id, publicId);
assert.strictEqual(recovered.next({status: 200, text: '{"main_url":"https://media.example/full.mp4","base_resp":{"StatusCode":0}}'}).value.url,
  "https://media.example/full.mp4");
assert.throws(() => recover().next(webDetail({series_id: "987"})), /剧集不匹配/);
assert.match(recover().next(webDetail({accessible_episode_cnt: 3})).value.url, /^https:\/\/djapi\./);
const wrongChapter = recover();
wrongChapter.next(webDetail());
assert.throws(() => wrongChapter.next({status: 200, text: body({"player_page": {series_id: "123456", vid: "456"}})}), /分集不匹配/);
const fromWebDetail = context.sourceExecute("detail", input, {});
const detailRequest = fromWebDetail.next().value;
assert.strictEqual(detailRequest.url, "https://hongguoduanju.com/detail?series_id=123456");
const webAgent = detailRequest.headers["User-Agent"];
assert.match(webAgent, /Windows NT .*Chrome\//);
assert.doesNotMatch(webAgent, /Mobile|Android/);
assert.strictEqual(fromWebDetail.next(webDetail()).value.chapters[3].videoId, publicId);

for (const number of [4, 5, 10]) {
  const ids = Array.from({length: number}, (_, i) => "v1_" + String(i + 1).padStart(16, "0"));
  const current = ids[number - 1];
  const flow = context.sourceExecute("resolve", {
    drama: input.drama, chapter: {...chapter, currentEpisode: number},
  }, {});
  const numeric = flow.next().value;
  assert.strictEqual(numeric.headers["User-Agent"], webAgent);
  const refresh = flow.next({status: 404, text: ""}).value;
  assert.strictEqual(refresh.headers["User-Agent"], webAgent);
  const page = flow.next(webDetail({accessible_episode_cnt: number, vid_list: ids})).value;
  assert.strictEqual(page.url, "https://hongguoduanju.com/player/123456/" + current);
  assert.strictEqual(page.headers["User-Agent"], webAgent);
  const playback = flow.next({status: 200, text: body({player_page: {series_id: "123456", vid: current}})}).value;
  assert.strictEqual(playback.headers["User-Agent"], webAgent);
  assert.strictEqual(playback.headers.Referer, page.url);
  assert.strictEqual(JSON.parse(playback.body).item_id, current);
  const media = flow.next({status: 200, text: JSON.stringify({
    main_url: "https://media.example/" + number + ".mp4", base_resp: {StatusCode: 0},
  })});
  assert.strictEqual(media.done, true);
  assert.strictEqual(media.value.headers["User-Agent"], webAgent);
  assert.strictEqual(media.value.variants[0].headers["User-Agent"], webAgent);
}

console.log("hongguo full playback and preview rejection checks passed");

{
  const start = (page = 1) => context.execute("search", {query: "剧 名", page}, {});
  let search = start();
  assert.match(search.next().value.url, /\/api\/search\/result\?/);
  const fallback = search.next({status: 444}).value;
  assert.equal(new URL(fallback.url).hostname, "hongguoduanju.com");
  assert.equal(new URL(fallback.url).searchParams.get("query"), "剧 名");
  assert.equal(fallback.credential, false);
  const row = '{"word_type":"short_play_name","video_data":{"series_id":7702289824606080025,"series_title":"剧名"}}';
  const result = search.next({status: 200, text: '{"suggest_list":[{"word_type":"title"},' + row + ',' + row + ']}'}).value;
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].sourceId, "7702289824606080025");
  assert.equal(result.hasMore, false);
  search = start();
  search.next();
  const page = search.next({status: 200, text: JSON.stringify({
    searchList: [{series_id_str: "123", series_title: "剧名"}], pageNum: 1, totalPages: 2, hasMore: true
  })});
  assert(page.done && page.value.hasMore);
  assert.equal(page.value.items[0].sourceId, "123");
  for (const [number, status] of [[2, 444], [1, 429], [1, 401], [1, 403]]) {
    search = start(number);
    search.next();
    assert.throws(() => search.next({status}), (error) => error.httpStatus === status);
  }
}
