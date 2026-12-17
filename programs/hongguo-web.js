"use strict";
var HG_WEB="https://hongguoduanju.com",HG_RANKS=[{id:"hongguo-hot",name:"总热播榜",path:"hot-drama"},{id:"hongguo-real",name:"真人剧榜",path:"hot-real-drama"},{id:"hongguo-comic",name:"漫剧榜",path:"hot-comic-drama"},{id:"hongguo-ai",name:"AI剧榜",path:"hot-ai-drama"}];
function hgRouter(body,prefixes){var data=assignment(body,/(?:window\.)?_ROUTER_DATA\s*=\s*/),loader=data&&data.loaderData||{};for(var i=0;i<prefixes.length;i++)for(var key of Object.keys(loader))if(key.startsWith(prefixes[i])&&!key.endsWith("_layout")&&loader[key]&&typeof loader[key]==="object")return loader[key];throw new Error("网页未返回有效数据");}
function hgPublicVideoId(value){return typeof value==="string"&&/^v1_[A-Za-z0-9_-]{16,128}$/.test(value);}
var HG_WEB_UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function* hgWebPage(url,prefixes){
 return hgRouter(yield* http(url,{headers:{"User-Agent":HG_WEB_UA}}),prefixes);
}

function* hgWebDetail(seriesId){
 var loader=yield* hgWebPage(HG_WEB+"/detail?series_id="+seriesId,["detail_page","detail_"]);
 var detail=loader.seriesDetail||{};
 if(String(detail.series_id_str||detail.series_id)!==seriesId)throw new Error("剧集不匹配");
 return detail;
}

function* hgWebPlayback(seriesId,videoId,quality){
 var page=HG_WEB+"/player/"+seriesId+"/"+videoId;
 var loader=yield* hgWebPage(page,["player_"]);
 if(String(loader.vid)!==videoId||String(loader.series_id)!==seriesId)throw new Error("分集不匹配");
 var info=loader.video_player_info||{},choices=[];
 function add(address){
  if(typeof address==="string"&&/^https:\/\//.test(address)&&hgMediaAddress(address))choices.push({url:address,height:0,headers:{"User-Agent":HG_WEB_UA,Referer:HG_WEB+"/"}});
 }
 [info.main_url,info.backup_url,info.url].concat(array(info.url_list)).forEach(add);
 if(!choices.length){
  var playback=yield* json(HG_WEB+"/api/video/protected/fallback-play-info",{method:"POST",headers:{"User-Agent":HG_WEB_UA,"Content-Type":"application/json",Origin:HG_WEB,Referer:page},body:JSON.stringify({item_id:videoId})});
  if(!playback.base_resp||Number(playback.base_resp.StatusCode)!==0)throw new Error("Playback unavailable");
  add(playback.main_url);
 }
 return select(choices,quality);
}

function* hgWebResolve(input,seriesId){
 var episode=input.chapter||{},videoId=String(episode.videoId||episode.id||"").split(":").pop();
 var numeric=/^\d{1,30}$/.test(videoId),quality=Number(input.quality)||0;
 if(!/^\d{1,30}$/.test(seriesId)||(!numeric&&!hgPublicVideoId(videoId)))throw new Error("分集标识无效");
 try{
  return yield* hgWebPlayback(seriesId,videoId,quality);
 }catch(error){
  if(error.httpStatus===404){
   var number=Number(episode.currentEpisode);
   if(Number.isInteger(number)&&number>0){
    var detail=yield* hgWebDetail(seriesId),publicId=array(detail.vid_list)[number-1];
    if(number<=Number(detail.accessible_episode_cnt)&&hgPublicVideoId(publicId)&&publicId!==videoId)
     return yield* hgWebPlayback(seriesId,publicId,quality);
   }
  }
  if(!numeric||error.httpStatus===401||error.httpStatus===403||error.httpStatus===429)throw error;
 }
 var reference=base64encode(JSON.stringify({content_type:1004,from_video_id:"",series_id:seriesId,vid:videoId,video_platform:3}));
 var data=hgBackupDecode(yield* http("https://djapi.999888456.xyz/api/hongguo/play?id="+encodeURIComponent(reference))),choices=[];
 array(data.key_urls).forEach(function(row){
  var key=String(row.kid||"");
  try{if(!/^[a-f0-9]{32}$/i.test(key)&&row.spade_a)key=hgContentKey(row.spade_a);}catch(error){return;}
  if(row.src&&/^https:\/\//.test(row.src))choices.push({url:row.src,height:Number((String(row.name||"").match(/\d+/)||[])[0])||0,key:/^[a-f0-9]{32}$/i.test(key)?key:"",headers:{Referer:HG_WEB+"/"}});
 });
 return select(choices,quality);
}
function hgBackupDecode(raw){if(!raw.startsWith("v2."))return JSON.parse(raw);var parts=raw.split(".");if(parts.length!==3)throw new Error("备用播放响应无效");var material=hexBytes(parts[1].slice(4)),mask=[104,64,70,166,190,168,143,130,225,254,251,217,196,34,45,60,29,20,103,105],previous=109;for(var i=0;i<material.length;i++){var current=material[i],slot=i%20,salt=mask[slot]^((90+13*slot)&255)^85,x=(current+215-11*i)&255;material[i]=previous^salt^((x<<3|x>>>5)&255);previous=current;}return JSON.parse(aescbc(parts[2],hex(material.slice(0,16)),hex(material.slice(16,32))));}
function* sourceExecute(action,input,state){if(action==="rankingBoards")return {items:HG_RANKS.map(function(row){return {id:row.id,source:"hongguo",name:row.name,description:"红果官方榜单"};})};if(action==="rankings"){var board=HG_RANKS.find(function(row){return row.id===input.board;});if(!board)throw new Error("榜单无效");var page=Number(input.page)||1,address=HG_WEB+"/rank/"+board.path+(page>1?"?page="+page:""),body=yield* http(address),items=[];nodes(body,"article").forEach(function(article){var link=nodes(article.html,'a[href*="series_id="]')[0],match=link&&link.attributes.href.match(/[?&]series_id=(\d+)/);if(!match)return;var image=nodes(article.html,"img")[0],title=first(link.attributes,["title"])||image&&image.attributes.alt||String(link.text).trim(),metric=String(article.text).match(/[0-9]+(?:\.[0-9]+)?[万亿]?热度/);items.push({rank:items.length+1,drama:hgDrama({series_id:match[1],series_name:title,series_cover:image&&image.attributes.src,heat:metric?metric[0]:""},"短剧"),metric:metric?metric[0]:""});});if(!items.length)throw new Error("榜单没有返回有效条目");return {items:items,page:page,hasMore:!!nodes(body,'nav[aria-label="榜单分页"] a[rel="next"]').length};}
if(action==="suggestions"){var data=yield* json(HG_WEB+"/incent_resource/suggestion?"+query({app_id:8662,query:input.query||"",count:10}));return {items:array(data.suggest_list||data.data&&data.data.suggest_list).slice(0,10).map(function(row){return String(row.name||row.keyword||"");}).filter(Boolean)};}
if(action==="search")return yield* hgSearch(input,state);

if(action==="recommendations"||action==="cachedRecommendations")action="catalog";
try{return yield* hgApp(action,input,state);}catch(appError){if(appError.httpStatus===429)throw appError;if(action==="catalog"||action==="check"){var genre=HG_GENRES.find(function(row){return row.id===input.category;})||HG_GENRES[0],slug={short_play:"real-drama",comic_series:"comic-drama",ai_series:"ai-drama"}[genre.id],page=Number(input.page)||1,loader=hgRouter(yield* http(HG_WEB+"/category/"+slug+(page>1?"?page="+page:"")),["category_page","category_"]);if(!Array.isArray(loader.recommendList))throw new Error("目录未返回有效数据");return {items:loader.recommendList.map(function(row){return hgDrama(row,genre.name);}).filter(function(row){return /^\d+$/.test(row.sourceId);}),page:page,totalPages:Number((loader.pagination||{}).totalPages)||null,hasMore:page<Number((loader.pagination||{}).totalPages)};}var drama=input.drama||{},id=String(drama.sourceId||"");
 if(action==="detail"||action==="metadata"){
  if(!/^\d{1,30}$/.test(id))throw new Error("剧集标识无效");
  var detail=yield* hgWebDetail(id);
  var chapters=array(detail.vid_list).map(function(vid,index){
   if(!hgPublicVideoId(vid)&&!/^\d{1,30}$/.test(String(vid)))return null;
   return {id:"hongguo:"+id+":"+vid,videoId:String(vid),currentEpisode:index+1,title:"第"+(index+1)+"集"};
  }).filter(Boolean);
  if(!chapters.length)throw new Error("详情未返回可用分集");
  return {drama:hgDrama(detail,drama.category),chapters:chapters};
 }
 if(action==="resolve")return yield* hgWebResolve(input,id);
 throw appError;
}}


function hgCached(state,key,force){
 var now=Date.now();state.hgCache=array(state.hgCache).filter(function(row){return now-row.at<60000&&now>=row.at;});
 var hit=!force&&state.hgCache.find(function(row){return row.key===key;});return hit?JSON.parse(JSON.stringify(hit.value)):null;
}
function hgRemember(state,key,value){
 state.hgCache=array(state.hgCache).filter(function(row){return row.key!==key;}).slice(-7);
 var encoded=JSON.stringify(value);if(encoded.length<=65536)state.hgCache.push({key:key,at:Date.now(),value:JSON.parse(encoded)});return value;
}
function hgSearchJSON(body){
 return JSON.parse(body.replace(/("series_id"\s*:\s*)(\d{16,20})(?=\s*[,}])/g,'$1"$2"'));
}
function* hgSearchNames(keyword){
 var body=yield* http(HG_WEB+"/incent_resource/suggestion?app_id=8662&query="+encodeURIComponent(keyword)+"&count=50",
  {headers:{"User-Agent":HG_WEB_UA,"Accept":"application/json","Referer":HG_WEB+"/"}});
 var data=hgSearchJSON(body),records=data.suggest_list||data.data&&data.data.suggest_list;
 if(!Array.isArray(records))throw new Error("搜索联想格式已变化");
 var rows=records.filter(function(row){
  return row&&row.word_type==="short_play_name"&&row.video_data&&/^\d+$/.test(row.video_data.series_id_str||row.video_data.series_id||"");
 });
 return {searchList:rows,pageNum:1,totalPages:1,hasMore:false};
}
function* hgSearch(input,state){
 var keyword=String(input.query||"").trim(),page=Number(input.page===undefined?1:input.page);
 if(!keyword)return empty();
 if(keyword.length>80||!Number.isInteger(page)||page<1||page>100)throw new Error("搜索条件无效");
 var key="search:"+keyword+":"+page,cached=hgCached(state,key,input.force);if(cached)return cached;
 var data;
 try{
  data=hgSearchJSON(yield* http(HG_WEB+"/api/search/result?"+query({aid:8662,query:keyword,page:page}),
   {headers:{"User-Agent":"Mozilla/5.0","Accept":"application/json","Referer":HG_WEB+"/"}}));
 }catch(error){
  if(page!==1||error.sourceError!=="http"||[0,404,444,500,502,503,504].indexOf(error.httpStatus)<0)throw error;
  data=yield* hgSearchNames(keyword);
  if(!data.searchList.length)throw error;
 }
 if(!data||data.code!==undefined&&Number(data.code)!==0||!Array.isArray(data.searchList)||Number(data.pageNum)!==page||typeof data.hasMore!=="boolean")throw new Error("搜索响应格式已变化");
 var seen={},items=data.searchList.map(function(row){return hgDrama(row,"短剧");}).filter(function(row){if(!/^\d+$/.test(row.sourceId)||seen[row.sourceId])return false;seen[row.sourceId]=true;return true;});
 if(data.searchList.length&&!items.length||!items.length&&data.hasMore)throw new Error("搜索未返回有效条目");
 return hgRemember(state,key,{items:items,page:page,totalPages:Number(data.totalPages)||null,hasMore:data.hasMore&&page<100});
}
