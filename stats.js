// 個人成績の集計(画面とは分けて、テストできるようにする)
'use strict';
/**
 * records: 1対局につき1件 {date:'YYYY-MM-DD', players:3|4, length:'han'|'ton'(4人打ち)/''|'yon'(3人打ちの3人回し|4人回し), rank:順位, score:スコア,
 *                         busted: true/false/null(トビの設定がない・計算済み入力は null), yaki: 同じく,
 *                         uki: 持ち点が返し点(基準)以上か。計算済み入力は null}
 *          古い順に並んでいること
 * chips:   対局の終わりにまとめて記録 {date, players, length, count, games:その回で本人が打った半荘数}
 * filter:  {players:3|4, length:'han'|'ton'(4人打ちだけ使う), san:'3'|'4'(3人打ちの回し方。省くと3人回し), period:'month'|'all', month:'YYYY-MM'}
 */
function matches(x,f){
  return x.players===f.players && (f.players===4 ? x.length===f.length : (x.length==='yon')===(f.san==='4')) && (f.period!=='month' || x.date.slice(0,7)===f.month);
}
const round2=v=>Math.round(v*100)/100||0;
// チップは対局の終わりにまとめて記録する。1半荘あたりの平均 = 増減の合計 ÷ その回で打った半荘数の合計
// (チップなしで終了した回は、記録がないので数えない)
function chipSummary(list){
  const total=list.reduce((a,c)=>a+c.count,0), games=list.reduce((a,c)=>a+c.games,0);
  return {chips:total, chipGames:games, chipAvg:games?Math.round(total/games*100)/100||0:null};
}
function summarize(records, chips, f){
  const list=records.filter(r=>matches(r,f)), n=list.length;
  const seats=f.players===3&&f.san==='4'?4:f.players;
  const counts=Array.from({length:seats},(_,i)=>list.filter(r=>r.rank===i+1).length);
  const sum=list.reduce((a,r)=>a+r.score,0);
  // 飛び率・焼き鳥率は、その記録がある対局だけで計算する
  const rate=key=>{ const t=list.filter(r=>r[key]===true||r[key]===false), hit=t.filter(r=>r[key]).length; return {hit, of:t.length, rate:t.length?hit/t.length:null}; };
  return {
    n, counts, ratios:counts.map(c=>n?c/n:null),
    avgRank:n?round2(list.reduce((a,r)=>a+r.rank,0)/n):null,
    total:round2(sum), best:n?Math.max(...list.map(r=>r.score)):null, worst:n?Math.min(...list.map(r=>r.score)):null,
    rentai:n?list.filter(r=>r.rank<=2).length/n:null,
    tobi:rate('busted'), yaki:rate('yaki'), uki:rate('uki'),
    ...chipSummary(chips.filter(c=>matches(c,f))),
    recent:list.slice(-50)
  };
}
if(typeof module!=='undefined') module.exports={summarize, matches};
