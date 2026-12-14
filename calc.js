// 麻雀の成績の計算(画面とは分けて、テストできるようにする)
// 持ち点は「百点単位の整数」で持つ(423 = 42,300点)。結果の点はスコア(1 = 1,000点分)
'use strict';

// 持ち点と返し点の差(百点単位)を、千点単位に丸める。ちょうど500点は round=0.5→切り上げ(0から遠い方) / 五捨六入は切り捨て
function roundScore(diffH, mode){
  const a=Math.abs(diffH), r=Math.floor((a+(mode==='56'?4:5))/10);
  return diffH<0 ? -r : r;
}
// 順位ウマ。zero-sum になる形だけを作る
function umaList(players, hi, lo){
  return players===3 ? [hi,0,-hi] : [hi,lo,-lo,-hi];
}
const clean = x => Math.round(x*100)/100 || 0;

/**
 * 1半荘を計算する
 * cfg : {players:3|4, seats:半荘を打つ人数(3人打ちの4人回しは4。省くと players と同じ), mode:'raw'|'done', start(百点), ret(百点=点を引く基準), uma:[順位ごと], sink:沈みウマの点(0=なし), tobi:点, yaki:点, tie:'split'|'oya', round:'45'|'56'}
 * h   : {ids:[打った人], values:{id:入力値}, tops:[1位が同点のとき選んだ人], oya:[起家に近い順に選んだ人],
 *        busted:[飛んだ人], busters:[受け取る人], yakis:[焼き鳥の人], adj:{id:調整}}
 * 戻り値: {ok:true, score:{id:点}, rank:{id:順位}, uki:{id:浮きか。計算済み入力は null}, auto:[自動で出した人]} または {ok:false, error, need?:{type:'oya', ids}}
 */
function calcHanchan(cfg, h){
  const ids=h.ids, n=cfg.seats||cfg.players, fail=(error,more)=>Object.assign({ok:false,error},more||{});
  if(ids.length!==n) return fail('打った人を'+n+'人選んでください');
  const tied=(h.tops||[]).filter(i=>ids.includes(i));
  if(tied.length===1) return fail('「1位が同点」では、2人以上を選んでください');
  if(tied.length>=n) return fail('全員が同点の場合は、調整欄を使わず、全員0点です');
  const has=i=>h.values[i]!=null && Number.isFinite(h.values[i]);
  let tops, rest;
  if(tied.length){
    tops=tied; rest=ids.filter(i=>!tied.includes(i));
    if(rest.some(i=>!has(i))) return fail('同点の1位以外の人を、全員入力してください');
  }else{
    const blank=ids.filter(i=>!has(i));
    if(blank.length!==1) return fail(blank.length? '1位の人以外を、全員入力してください' : '1位の人の欄は空にしてください(欄を選んで「欄を空に」)');
    tops=blank; rest=ids.filter(i=>i!==blank[0]);
  }
  // 入力した人が1位より上になっていないか
  const sum=rest.reduce((a,i)=>a+h.values[i],0);
  const topMax=(cfg.mode==='raw' ? cfg.start*n - sum : -sum)/tops.length;
  if(rest.some(i=>h.values[i]>topMax)) return fail('入力した人が1位より上になっています。数字を確認してください');

  // 2位以下の順位
  const order=rest.slice().sort((a,b)=>h.values[b]-h.values[a]);
  const groups=[];
  order.forEach(i=>{ const g=groups[groups.length-1]; if(g && h.values[g[0]]===h.values[i]) g.push(i); else groups.push([i]); });
  const score={}, rank={}; let pos=tops.length;
  for(const g of groups){
    if(g.length>1 && cfg.mode==='raw' && cfg.tie==='oya'){
      const picked=(h.oya||[]).filter(i=>g.includes(i));
      if(picked.length<g.length-1) return fail('同点です。起家に近い人から順に選んでください',{need:{type:'oya',ids:g}});
      const seq=picked.concat(g.filter(i=>!picked.includes(i)));
      seq.forEach((i,k)=>{ rank[i]=pos+k+1; score[i]=roundScore(h.values[i]-cfg.ret,cfg.round)+cfg.uma[pos+k]; });
    }else{
      const share=cfg.mode==='raw' ? cfg.uma.slice(pos,pos+g.length).reduce((a,b)=>a+b,0)/g.length : 0;
      g.forEach(i=>{ rank[i]=pos+1; score[i]=cfg.mode==='raw' ? roundScore(h.values[i]-cfg.ret,cfg.round)+share : h.values[i]; });
    }
    pos+=g.length;
  }
  // 沈みウマ: 基準の点に届かない人が、順位に関係なく決まった点を払う(ちょうどは浮き)。
  // 1位も届かない=全員が沈んだときは、なし。払った点は、次の「合計が0になるように」で1位に入る
  if(cfg.mode==='raw' && cfg.sink && topMax>=cfg.ret) rest.forEach(i=>{ if(h.values[i]<cfg.ret) score[i]-=cfg.sink; });
  // 1位は、合計が0になるように(同点なら等分)
  const restScore=rest.reduce((a,i)=>a+score[i],0);
  tops.forEach(i=>{ rank[i]=1; score[i]=-restScore/tops.length; });

  // ここから人ごとの足し引き(持ち点入力のときだけ。計算済みの入力は、含めた数字を入れる)
  if(cfg.mode==='raw'){
    const busted=(h.busted||[]).filter(i=>ids.includes(i)), busters=(h.busters||[]).filter(i=>ids.includes(i));
    if(cfg.tobi){
      if(ids.some(i=>has(i)&&!tied.includes(i)&&h.values[i]<0&&!busted.includes(i))) return fail('持ち点がマイナスの人がいます。「飛んだ人」で選んでください');
      if(busted.length && !busters.length) return fail('トビの点を受け取る人を選んでください');
      if(!busted.length && busters.length) return fail('飛んだ人を選んでください');
      if(busted.some(i=>busters.includes(i))) return fail('飛んだ人は、受け取る人に選べません');
      if(busted.length){
        busted.forEach(i=>score[i]-=cfg.tobi);
        busters.forEach(i=>score[i]+=cfg.tobi*busted.length/busters.length);
      }
    }
    if(cfg.yaki){
      const y=(h.yakis||[]).filter(i=>ids.includes(i)), w=ids.filter(i=>!y.includes(i));
      y.forEach(i=>score[i]-=cfg.yaki*w.length);   // 焼き鳥の人は、あがれた人全員に払う
      w.forEach(i=>score[i]+=cfg.yaki*y.length);
    }
  }
  const adj=zeroSumFill(ids, h.adj||{});
  if(!adj.ok) return fail('調整欄の合計が0になっていません');
  ids.forEach(i=>score[i]=clean(score[i]+adj.values[i]));
  // 浮き: 持ち点が基準(返し点・沈みの基準)以上。持ち点を入力したときだけ分かる(1位の持ち点は残りから出す)
  const uki={};
  ids.forEach(i=>uki[i]=cfg.mode!=='raw' ? null : (tops.includes(i)?topMax:h.values[i])>=cfg.ret);
  return {ok:true, score, rank, uki, auto:tops};
}
// 合計0の入力欄: 空きが1つなら自動で埋める。それ以外の空きは0。合計が0でなければ ok:false
function zeroSumFill(ids, input){
  const values={}, blank=ids.filter(i=>input[i]==null);
  ids.forEach(i=>values[i]=input[i]||0);
  let auto=null;
  if(blank.length===1){ auto=blank[0]; values[auto]=-ids.reduce((a,i)=>a+values[i],0)||0; }
  const ok=Math.abs(ids.reduce((a,i)=>a+values[i],0))<1e-9;
  return {ok, values, auto};
}
// 3人打ちで3人回しと4人回し(4人が同じ半荘を打つ)が混ざった日の、チップの分け方
// games: [{kind:''|'yon', mark:切り替えたときに入力した「最初からの増減」{id:枚数}}] 古い順。final: 最後に入力した「最初からの増減」
// 戻り値: {kind:{id:枚数}}。回し方が変わった所に mark がなければ分けられないので null
function chipSplit(games, final){
  if(!games.length) return null;
  const out={}; let prev={};
  for(let i=0;i<games.length;i++){
    const g=games[i], last=i===games.length-1;
    if(!last && games[i+1].kind===g.kind) continue;
    const now=last?final:g.mark;
    if(!now) return null;
    const o=out[g.kind]||(out[g.kind]={});
    new Set(Object.keys(now).concat(Object.keys(prev))).forEach(id=>o[id]=(o[id]||0)+(now[id]||0)-(prev[id]||0));
    prev=now;
  }
  return out;
}
if(typeof module!=='undefined') module.exports={roundScore, umaList, calcHanchan, zeroSumFill, chipSplit};
