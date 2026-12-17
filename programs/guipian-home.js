var gpHost="https://www.guipianw.org",gpSource="guipian-home";
var gpCategories=[{id:"latest",name:"最近更新"},{id:"all",name:"全部影片"},{id:"rank",name:"排行榜"}];
function* gpGet(path){
 return yield* http(gpHost+path,{headers:{"User-Agent":"Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",Referer:gpHost+"/"}});
}
function gpDrama(id,title,cover){
 return {id:gpSource+":"+id,source:gpSource,sourceId:id,title:title,cover:cover||"",category:"鬼片之家",episodes:0};
}
function gpList(body,latest){
 var seen={},items=[];
 var selector=latest?"a.hl-item-wrap[title]":"a.hl-item-thumb[title]";
 nodes(body,selector).forEach(function(row){
  var attr=row.attributes,match=/^\/nv\/(\d+)\.html$/.exec(attr.href||""),title=String(attr.title||"").trim();
  if(!match||!title||seen[match[1]])return;
  seen[match[1]]=true;
  items.push(gpDrama(match[1],title,url(attr["data-original"])));
 });
 return items;
}
function gpChapters(body,id){
 var lines={},seen={},main=attr(body,"a.hl-play-btn","href");
 nodes(body,'a[href^="/play/"]').forEach(function(row){
  var href=row.attributes.href,parts=/^\/play\/(\d+)-(\d+)-(\d+)\.html$/.exec(href);
  if(!parts||parts[1]!==id||seen[href]||Number(parts[2])<1||Number(parts[3])<1)return;
  var name=String(row.text||"").trim();
  if(!name||/^(立即播放|播放|在线播放)$/.test(name))return;
  seen[href]=true;
  var line=parts[2],ep=Number(parts[3]);
  if(!lines[line])lines[line]=[];
  lines[line].push({id:gpSource+":"+id+":"+line+"-"+ep,source:gpSource,pageURL:gpHost+href,title:name,currentEpisode:ep});
 });
 var choices=Object.keys(lines).sort(function(a,b){return lines[b].length-lines[a].length;});
 if(!choices.length)throw new Error("鬼片之家暂无分集");
 var selected=choices.find(function(line){
  return lines[line].length===lines[choices[0]].length&&lines[line].some(function(row){return row.pageURL===gpHost+main;});
 })||choices[0];
 return lines[selected].sort(function(a,b){return a.currentEpisode-b.currentEpisode;});
}
function* sourceExecute(action,input,state){
 if(action==="categories")return {items:gpCategories};
 if(action==="catalog"||action==="search"||action==="check"){
  var page=Number(input.page||1),category=input.category||"latest",keyword=String(input.query||"").trim();
  if(!Number.isInteger(page)||page<1||page>1000||keyword.length>80)throw new Error("查询参数无效");
  if(action==="search"&&!keyword)return empty();
  var path,latest=false;
  if(keyword){
   if(page>1)return empty();
   path="/vodsearch/-------------.html?wd="+encodeURIComponent(keyword);
  }else if(category==="all"){
   path="/vodshow/3--------"+page+"---.html";
  }else{
   if(page>1)return empty();
   latest=category==="latest";
   if(!latest&&category!=="rank")throw new Error("分类无效");
   path=latest?"/map.html":"/label/rank.html";
  }
  var body=yield* gpGet(path),items=gpList(body,latest);
  var next="/vodshow/3--------"+(page+1)+"---.html";
  return {items:items,page:page,count:items.length,hasMore:!keyword&&category==="all"&&items.length>0&&body.indexOf(next)>=0};
 }
 var drama=input.drama||{},id=String(drama.sourceId||"");
 if(!/^\d+$/.test(id)||drama.source&&drama.source!==gpSource||drama.id&&drama.id!==gpSource+":"+id)throw new Error("鬼片之家作品标识不符");
 if(action==="detail"){
  var body=yield* gpGet("/nv/"+id+".html"),title=nodeText(body,"h2.hl-dc-title");
  if(!title)throw new Error("鬼片之家详情暂不可用");
  var episodes=gpChapters(body,id),value=gpDrama(id,title,drama.cover||url(attr(body,'meta[property="og:image"]',"content")));
  value.episodes=episodes.length;
  return {drama:value,chapters:episodes};
 }
 if(action==="resolve"){
  var chapter=input.chapter||{},parts=/^guipian-home:(\d+):([1-9]\d*)-([1-9]\d*)$/.exec(chapter.id||"");
  if(!parts||parts[1]!==id||chapter.currentEpisode&&Number(chapter.currentEpisode)!==Number(parts[3]))throw new Error("鬼片之家分集不符");
  var path="/play/"+id+"-"+parts[2]+"-"+parts[3]+".html";
  if(chapter.pageURL&&chapter.pageURL!==gpHost+path)throw new Error("鬼片之家播放页不符");
  var player=assignment(yield* gpGet(path),/\bvar\s+player_aaaa\s*=\s*/);
  if(!player||player.flag!=="play"||String(player.id)!==id||String(player.sid)!==parts[2]||String(player.nid)!==parts[3]||
     Number(player.encrypt)!==0||Number(player.trysee||0)!==0||Number(player.points||0)!==0||!/^https:\/\/[a-zA-Z0-9.-]+\/[^\s?#]+\.m3u8(?:\?[^\s]*)?$/i.test(player.url))throw new Error("鬼片之家未返回公开分集地址");
  return {url:player.url,quality:0,qualities:[],headers:{Referer:gpHost+"/"}};
 }
 throw new Error("鬼片之家不支持此操作");
}
