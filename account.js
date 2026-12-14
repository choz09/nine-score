// ログインと記録の保存(画面の本体は index.html)。接続の設定がないときは何も表示せず、サンプル版のまま動く
'use strict';
const ACC={CONN:'nineScoreConn', idleLogoutMs:60*60000, statsCloseMs:2*60000, timeoutMs:20000};
const DEFAULT_URL='https://script.google.com/macros/s/AKfycbwBbPo8JP5keaH6NmHJAXojO3KHM1pmlQHMeLRjmckIsWxT22PKspZmXa7wyDt883UzVw/exec';   // 成績の窓口のURL(合言葉がなければ何も返さない)。入力の手間を減らすため最初から入れる
let conn=null; try{ const c=JSON.parse(localStorage.getItem(ACC.CONN)); if(c&&c.url&&c.key) conn=c; }catch(e){}
let user=null;              // {token, name, isPublic, friends}
let dlg=null;               // 開いている小窓 {type:'login'|'register'|'menu'|'conn'|'stats', ...}
let saveState={id:null, saved:'', busy:false, msg:''};   // saved=保存したときの内容
let lastTouch=Date.now();

async function api(action,body){
  const ctl=new AbortController(), timer=setTimeout(()=>ctl.abort(),ACC.timeoutMs);
  try{
    const res=await fetch(conn.url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(Object.assign({key:conn.key,action},body||{})),signal:ctl.signal});
    return await res.json();
  }catch(e){ return {ok:false,error:'net',msg:'通信できません。少し待って、もう一度お試しください'}; }
  finally{ clearTimeout(timer); }
}

// ---- 保存する内容 ----
function newSessionId(){ return 's-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10); }
function sessionPayload(){
  if(!saveState.id) saveState.id=newSessionId();
  const named=id=>members.find(m=>m.id===id).name.trim(), split=splitChips();
  return {id:saveState.id, players:set.players, length:set.players===4?set.length:'',
    games:games.map(g=>g.h.ids.map(id=>({name:named(id), rank:g.r.rank[id], score:g.r.score[id],
      busted:g.cfg.mode==='raw'&&g.cfg.tobi ? g.h.busted.includes(id) : null,
      yaki:g.cfg.mode==='raw'&&g.cfg.yaki ? g.h.yakis.includes(id) : null,
      uki:g.r.uki[id]}))),
    // 3人打ちは、3人回し(length='')と4人回し(length='yon')に分けて送る
    chips:split ? [].concat(...Object.keys(split).map(kind=>members.filter(m=>m.name.trim()&&games.some(g=>kindOf(g)===kind&&g.h.ids.includes(m.id)))
      .map(m=>({name:m.name.trim(), count:split[kind][m.id]||0, length:kind})))) : null};
}
const isSaved=()=>!!saveState.saved&&saveState.saved===JSON.stringify(sessionPayload());
function duplicateName(){
  const seen={}; for(const m of members){ const k=m.name.normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase(); if(!k) continue; if(seen[k]) return m.name.trim(); seen[k]=1; }
  return '';
}
async function saveGames(){
  const d=duplicateName();
  if(d){ saveState.msg='同じ名前があります。名前を分けてください'; render(); return; }
  // 保存する人以外の登録者は、本人が暗証番号を入れて確認した分だけ記録する
  saveState.busy=true; saveState.msg='確認しています…'; render();
  const pc=await api('precheck',{token:user.token, names:members.map(m=>m.name.trim()).filter(Boolean)});
  saveState.busy=false;
  if(!pc.ok){ saveState.msg=pc.msg||'確認できませんでした'; if(pc.error==='auth') user=null; render(); return; }
  const proofs=saveState.proofs||(saveState.proofs={});
  const pending=(pc.registered||[]).filter(t=>!proofs[t.key]);
  saveState.msg='';
  if(pending.length){ openDlg({type:'verify', queue:pending, i:0, step:'ask'}); render(); return; }
  await doSave();
}
async function doSave(){
  if(!user) return;
  const payload=sessionPayload();
  saveState.busy=true; saveState.msg='保存しています…'; render();
  const r=await api('save',{token:user.token, session:payload, proofs:saveState.proofs||{}});
  saveState.busy=false;
  if(r.ok){ saveState.saved=JSON.stringify(payload); saveState.skipped=r.skipped||[]; saveState.unverified=r.unverified||[]; saveState.msg=''; if(user) user.friends=r.friends; api('settings',{token:user&&user.token, settings:set}); }
  else { saveState.msg=r.msg||'保存できませんでした'; if(r.error==='auth') user=null; }
  render();
}

// 記録されなかった人(未登録・名前なし)。表の下の幅の広い場所にまとめて出す(名前の途中では折り返さない)
const namelessNames=()=>members.filter(m=>!m.name.trim()&&games.some(g=>g.h.ids.includes(m.id))).map(m=>nameOf(m.id));
function skippedBar(){
  if(!saveState.saved||saveState.msg||!isSaved()) return '';
  const list=saveState.skipped||[], nameless=namelessNames(), unv=saveState.unverified||[];
  const san=n=>n+(/(さん|くん|ちゃん)$/.test(n)?'':'さん');
  const grp=(arr,reason)=>'<div class="sk">'+arr.map((n,i)=>'<span class="nb">'+esc(san(n))+(i<arr.length-1?'・</span><wbr>':'の記録は残りません</span>')).join('')+'<i>'+reason+'</i></div>';
  const lines=[];
  if(list.length) lines.push(grp(list,'(成績ツールに登録していないため)'));
  if(unv.length) lines.push(grp(unv,'(本人確認をしていないため)'));
  if(nameless.length) lines.push('<div class="sk">'+esc(nameless.join('・'))+'は名前がないので記録は残りません</div>');
  return lines.length?'<div class="skipbar">'+lines.join('')+'</div>':'';
}
// 結果の画面に出す、保存の欄
function vSave(){
  if(!conn) return '';
  const nameless=namelessNames();
  if(!user) return '<button class="pri" data-x="login">ログインして<br>記録を保存</button><p class="msg">'+(saveState.msg?esc(saveState.msg):'記録が残るのは、<br>成績ツールに<br>登録した方だけです')+'</p>';
  const done=isSaved();
  return '<button class="pri" data-x="save"'+(done||saveState.busy?' disabled':'')+'>'+(done?'保存しました':saveState.saved?'直した内容を保存':'記録を保存')+'</button>'
    +(done?'<button class="pri" data-x="finishout">ログアウトして終了</button>':'')
    +'<p class="msg'+(saveState.msg&&!saveState.busy?' ng':'')+'">'+esc(saveState.msg||(!done&&nameless.length?nameless.join('・')+'は名前がないので保存されません':''))+'</p>';
}
// 参加者の画面に出す、一緒に打ったことがある人
function vFriends(){
  if(!user) return conn?'<p class="msg">ログインすると、前に一緒に打った人の名前が出ます</p>':'';
  if(members.length>=6&&members.every(m=>m.name.trim())) return '';
  const used=members.map(m=>m.name.trim()), list=user.friends.filter(f=>!used.includes(f.name)).slice(0,8);
  if(!list.length) return '';
  return '<div class="lab">前に一緒に打った人(タップで入ります)</div><div class="friends">'+list.map(f=>'<button data-x="friend" data-v="'+esc(f.name)+'">'+esc(f.name)+'</button>').join('')+'</div>';
}
function addFriend(name){
  let m=members.find(x=>!x.name.trim());
  if(!m&&members.length<6){ m={id:nextId++,name:''}; members.push(m); }
  if(m) m.name=name;
}

// ---- ログインしたとき・やめたとき ----
function onLogin(r){
  user={token:r.token, name:r.name, isPublic:r.isPublic, friends:r.friends||[]};
  // 前回の設定を入れる(対局が始まる前だけ)
  if(!games.length&&r.settings&&(r.settings.players===3||r.settings.players===4)){
    set=Object.assign({},set,{mawashi:'3'},r.settings); set.uma=(r.settings.uma||DEF[set.players].uma).slice(); umaMemo={};
    fitMembers();
  }
  if(!games.length&&!members.some(m=>m.name.trim()===r.name)){ const e=members.find(m=>!m.name.trim()); if(e) e.name=r.name; }
  saveState.msg='';
}
function logout(){
  if(user) api('logout',{token:user.token});
  user=null; closeDlg();
}

function finishAndLogout(){
  logout();
  saveState={id:null,saved:'',busy:false,msg:''}; games=[]; chip=null; entry=null;
  sw=null; members=Array.from({length:seats()},()=>({id:nextId++,name:''})); screen='setup'; render();
}

// ---- 小窓 ----
const overlay=()=>document.getElementById('acc');
function closeDlg(){ dlg=null; renderDlg(); }
function openDlg(d){ dlg=Object.assign({name:'',pin:'',pin2:'',field:'',isPublic:true,msg:'',busy:false},d); renderDlg(); }
const dots=s=>'●'.repeat(s.length)+'○'.repeat(4-s.length);
const pinPad=(quit)=>'<div class="pad pinpad">'+['1','2','3','4','5','6','7','8','9'].map(k=>'<button data-x="pin" data-v="'+k+'">'+k+'</button>').join('')
  +'<button class="fn" data-x="pin" data-v="back">1字消す</button><button data-x="pin" data-v="0">0</button><button class="fn" data-x="pin" data-v="clear">全部消す</button></div><button class="quitbtn" data-x="close">'+(quit||'やめる')+'</button>';
function renderDlg(){
  const o=overlay();
  o.className=dlg?'ov':''; o.hidden=!dlg;
  if(!dlg){ o.innerHTML=''; return; }
  const d=dlg, nameBox=(d.type==='register'?'<div class="notice"><b>アプリのアカウント名で登録</b><span>違う名前だと本人が使えず<br>記録を削除する場合あり</span></div>':'')+'<div class="lab">'+(d.type==='register'?'アプリのアカウント名':'名前(アプリのアカウント名と同じ名前)')+'</div><input id="accName" enterkeyhint="done" maxlength="12" autocomplete="off" autocapitalize="off" value="'+esc(d.name)+'">';
  const pinBtn=(f,label)=>'<button class="pinbox'+(d.field===f?' act':'')+(d.type==='verify'&&d.msg?' bad':'')+'" data-x="field" data-v="'+f+'">'+label+' <b>'+dots(d[f])+'</b></button>';
  let h='';
  if(d.type==='login'||d.type==='register'){
    const reg=d.type==='register';
    h='<div class="md acc2"><div><p class="guide">'+(reg?'はじめての登録':'ログイン')+'</p>'+nameBox+pinBtn('pin','暗証番号(4けた)')+'<div class="pinnote">成績ツール専用の番号です。<br>アプリのパスワードとは別です</div>'+(reg?pinBtn('pin2','もう一度'):'')
      +(reg?'<div class="lab">成績の公開(あとから変えられます)</div><div class="seg"><button data-x="pub" data-v="1"'+(d.isPublic?' class="on"':'')+'>公開</button><button data-x="pub" data-v="0"'+(d.isPublic?'':' class="on"')+'>非公開</button></div>'
        +'<p class="msg">名前と成績を保存します。'+(d.isPublic?'公開にすると、一緒に打ったことがある人が、あなたの成績を見られます。':'非公開にすると、通算の成績はあなただけが見られます。')+'</p>':'')
      +'<p class="msg ng">'+esc(d.msg)+'</p>'
      +'<button class="pri" data-x="submit"'+(d.busy?' disabled':'')+'>'+(d.busy?'通信しています…':reg?'登録する':'ログイン')+'</button>'
      +'<button data-x="switch">'+(reg?'登録済みの方はログイン':'はじめての方は登録')+'</button></div><div>'+pinPad()+(reg?'<p class="msg noreg">登録しなくても得点計算は使えます(記録なし)</p>':'')+(reg?'<button type="button" class="quitbtn guidebtn" data-guide="open" style="margin-top:24px">アプリ登録用QRを表示</button>':'')+'</div></div>';
  }else if(d.type==='verify'){
    const t=d.queue[d.i], nm=esc(t.name)+'さん', prog=d.queue.length>1?'<small>('+(d.i+1)+'/'+d.queue.length+')</small>':'';
    if(d.step==='ask') h='<div class="md"><p class="guide">'+nm+'は、成績ツールに登録されています'+prog+'</p><p class="guide">ご本人ですか?</p>'
      +'<button class="pri vb" data-x="vyes">はい(暗証番号を入れる)</button><button class="vb" data-x="vno" style="margin-top:4px">いいえ(名前を直す)</button>'
      +'<button class="txtbtn" data-x="vskip" style="margin-top:8px">確認しない(この人の記録は残さない)</button><div class="vsep"><button class="txtbtn" data-x="close" style="width:100%">保存をやめる</button></div></div>';
    else if(d.step==='no') h='<div class="md"><p class="guide">別の方でしたら、名前を直してください</p><p class="vno">結果の画面の<b>「対局に戻る」</b>→<b>「参加者の追加・名前の変更」</b>で直せます。<br>名前を空欄にすると、記録しないゲストになります。</p><button class="pri vb" data-x="close">閉じる</button></div>';
    else h='<div class="md acc2"><div><p class="guide">'+nm+'の暗証番号'+prog+'</p>'+pinBtn('pin','暗証番号(4けた)')+(d.msg?'<div class="errband">'+esc(d.msg)+'</div>':'<div class="pinnote">ご本人だけが入力してください</div>')
      +'<button class="pri vb" data-x="vsubmit"'+(d.busy||d.pin.length!==4?' disabled':'')+'>'+(d.busy?'確認しています…':'確認する')+'</button><button class="txtbtn" data-x="vskip">確認しない(この人の記録は残さない)</button></div><div>'+pinPad('保存をやめる')+'</div></div>';
  }else if(d.type==='menu'){
    h='<div class="md"><p class="guide">'+esc(user.name)+' さん</p><button data-x="stats">成績を見る</button>'
      +'<div class="lab">成績の公開</div><div class="seg"><button data-x="vis" data-v="1"'+(user.isPublic?' class="on"':'')+'>公開</button><button data-x="vis" data-v="0"'+(user.isPublic?'':' class="on"')+'>非公開</button></div>'
      +'<p class="msg">'+esc(d.msg||(user.isPublic?'一緒に打ったことがある人が、あなたの成績を見られます':'通算の成績は、あなただけが見られます'))+'</p>'
      +'<button data-x="logout">ログアウト</button><button class="pri" data-x="close">閉じる</button></div>';
  }else if(d.type==='conn'){
    h='<div class="md"><p class="guide">接続の設定(スタッフ用)</p><input id="cfgKey" type="text" style="-webkit-text-security:disc" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="合言葉(APP_KEY)"><label class="lab"><input type="checkbox" id="cfgShow" data-x="showkey"> 合言葉を表示する</label><details><summary>窓口のURL</summary><input id="cfgUrl" autocomplete="off" autocapitalize="off" value="'+DEFAULT_URL+'"></details>'
      +'<p class="msg ng">'+esc(d.msg)+'</p><button class="pri" data-x="connsave">保存して接続する</button><button data-x="connoff">接続をやめる</button><button data-x="close">閉じる</button></div>';
  }else if(d.type==='stats'){
    const others=user.friends.filter(f=>f.canView);
    h='<div class="statswrap"><div class="statsbar"><label>見る人 <select id="who"><option value="">'+esc(user.name)+'(自分)</option>'
      +others.map(f=>'<option value="'+esc(f.name)+'"'+(d.target===f.name?' selected':'')+'>'+esc(f.name)+'</option>').join('')+'</select></label>'
      +'<span><b>'+esc(d.target||user.name)+' さんの成績</b>'+esc(d.msg||'見られる人だけ選べます')+'</span><button data-x="close">閉じる</button></div>'
      +(d.data?'<iframe id="statsFrame" src="stats.html?embed=1" title="個人成績"></iframe>':'<p class="guide" style="margin:auto;color:#f7f4ec">読み込んでいます…</p>')+'</div>';
  }
  o.innerHTML=h;
}
// 成績の画面(iframe)が読み込まれたときに、ここから数字を受け取る
window.statsData=()=>dlg&&dlg.type==='stats'&&dlg.data ? {records:dlg.data.records, chips:dlg.data.chips, month:dlg.data.month, name:dlg.target||user.name} : null;
window.statsTouched=()=>{ lastTouch=Date.now(); };
async function openStats(target){
  openDlg({type:'stats',target:target||''});
  const mine=dlg, r=await api('stats',{token:user.token, target:target||undefined});
  if(dlg!==mine) return;
  if(r.ok){ dlg.data=r; user.friends=r.friends; }
  else if(r.error==='auth'){ user=null; openDlg({type:'login',msg:r.msg}); render(); return; }
  else { dlg.msg=r.msg; dlg.data={records:[],chips:[]}; }
  renderDlg();
}
async function verifyStep(){
  const d=dlg, t=d.queue[d.i]; if(d.busy) return;
  d.busy=true; d.msg=''; renderDlg();
  const r=await api('verify',{token:user.token, name:t.name, pin:d.pin});
  if(dlg!==d) return;
  d.busy=false;
  if(r.ok){ (saveState.proofs=saveState.proofs||{})[t.key]=r.proof; verifyNext(); }
  else if(r.error==='auth'){ user=null; closeDlg(); saveState.msg=r.msg||''; render(); }
  else { d.msg=r.msg||'確認できませんでした'; d.pin=''; renderDlg(); }
}
function verifyNext(){
  const d=dlg; d.i++; d.step='ask'; d.pin=''; d.msg='';
  if(d.i>=d.queue.length){ closeDlg(); doSave(); } else renderDlg();
}
async function submit(){
  const d=dlg, reg=d.type==='register';
  d.msg=!d.name.trim()?'名前を入力してください':d.pin.length!==4?'暗証番号を4けた入れてください':reg&&d.pin2.length!==4?'「もう一度」の欄も4けた入れてください':reg&&d.pin!==d.pin2?'2回の暗証番号が違います':'';
  if(d.msg){ renderDlg(); return; }
  d.busy=true; renderDlg();
  const r=await api(reg?'register':'login',{name:d.name, pin:d.pin, isPublic:d.isPublic});
  if(dlg!==d) return;
  d.busy=false;
  if(r.ok){ onLogin(r); closeDlg(); render(); }
  else { d.msg=r.msg||(r.error==='key'?'接続の設定を確認してください':'ログインできません'); d.pin=''; d.pin2=''; d.field='pin'; renderDlg(); }
}

// ヘッダーの右側
function renderAccount(){
  const el=document.getElementById('account');
  el.innerHTML=!conn?'サンプル版(保存されません)':user?'<button data-x="menu">'+esc(user.name)+' さん ▾</button>':'<button data-x="login">ログイン</button>';
}

document.addEventListener('click',e=>{
  const b=e.target.closest('[data-x]'); if(!b||b.disabled) return;
  const x=b.dataset.x, v=b.dataset.v;
  if(x==='login') openDlg({type:'login'});
  else if(x==='menu') openDlg({type:'menu'});
  else if(x==='close') closeDlg();
  else if(x==='switch') openDlg({type:dlg.type==='login'?'register':'login', name:dlg.name});
  else if(x==='field'){ dlg.field=v; if(dlg[v].length===4) dlg[v]=''; dlg.msg=''; renderDlg(); }
  else if(x==='pin'){
    if(!dlg.field) dlg.field='pin';
    let s=dlg[dlg.field];
    s=v==='clear'?'':v==='back'?s.slice(0,-1):(s.length<4?s+v:s);
    dlg[dlg.field]=s; dlg.msg='';
    if(dlg.type==='verify'&&s.length===4&&v!=='back'){ renderDlg(); verifyStep(); return; }
    if(dlg.type==='register'&&dlg.field==='pin'&&s.length===4&&v!=='back') dlg.field='pin2';
    renderDlg();
  }
  else if(x==='vyes'){ dlg.step='pin'; dlg.pin=''; dlg.field='pin'; dlg.msg=''; renderDlg(); }
  else if(x==='vno'){ dlg.step='no'; renderDlg(); }
  else if(x==='vskip') verifyNext();
  else if(x==='vsubmit'){ if(dlg.pin.length!==4){ dlg.msg='暗証番号を4けた入れてください'; renderDlg(); } else verifyStep(); }
  else if(x==='pub'){ dlg.isPublic=v==='1'; renderDlg(); }
  else if(x==='submit') submit();
  else if(x==='logout'){ logout(); render(); }
  else if(x==='vis'){
    const want=v==='1'; if(want===user.isPublic) return;
    dlg.msg='変更しています…'; renderDlg();
    api('visibility',{token:user.token,isPublic:want}).then(r=>{ if(r.ok&&user){ user.isPublic=r.isPublic; if(dlg) dlg.msg=''; } else if(dlg) dlg.msg=r.msg||'変更できませんでした'; renderDlg(); });
  }
  else if(x==='stats') openStats('');
  else if(x==='save') saveGames();
  else if(x==='finishout'){
    // 次のお客様のために、ログアウトして今の対局も片づける(保存は済んでいる)
    ask('ログアウトして終了します。画面の対局は消えます。'+((saveState.skipped||[]).length||(saveState.unverified||[]).length||namelessNames().length?'保存したのは、成績ツールに登録して本人確認をした方の分だけです':'保存は済んでいます')+'。よろしいですか?',()=>finishAndLogout());
  }
  else if(x==='friend'){ addFriend(v); render(); }
  else if(x==='showkey'){ document.getElementById('cfgKey').style.webkitTextSecurity=document.getElementById('cfgShow').checked?'none':'disc'; return; }
  else if(x==='connsave'){
    const url=document.getElementById('cfgUrl').value.trim()||DEFAULT_URL, key=document.getElementById('cfgKey').value.replace(/\s/g,'');
    if(!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)||!key){ dlg.msg='URLと合言葉を確認してください'; renderDlg(); return; }
    conn={url,key}; try{ localStorage.setItem(ACC.CONN,JSON.stringify(conn)); }catch(err){}
    closeDlg(); render();
  }
  else if(x==='connoff'){ ask('接続をやめると、この端末では保存できなくなります。スタッフの操作です。よろしいですか?',()=>{ conn=null; user=null; try{ localStorage.removeItem(ACC.CONN); }catch(err){} closeDlg(); render(); }); }
});
document.addEventListener('input',e=>{ if(e.target.id==='accName'&&dlg) dlg.name=e.target.value; });
document.addEventListener('keydown',e=>{ if(e.key==='Enter'&&e.target.tagName==='INPUT') e.target.blur(); });
document.addEventListener('change',e=>{ if(e.target.id==='who') openStats(e.target.value); });
// 接続の設定: 左上の画面名を2秒長押し
let connTimer=null;
document.addEventListener('pointerdown',e=>{ checkIdle(Date.now()); lastTouch=Date.now(); if(e.target.id==='title') connTimer=setTimeout(()=>openDlg({type:'conn'}),2000); });
['pointerup','pointercancel'].forEach(n=>document.addEventListener(n,()=>clearTimeout(connTimer)));
// 共用のタブレットなので、触らない時間が続いたら成績を閉じる・ログアウトする(対局の入力内容は残る)
function checkIdle(now){
  // アプリ登録の案内を開いている間は数えない(スマホで登録している間に、入力中の画面が消えないように)
  const guide=document.getElementById('appGuide');
  if(guide&&guide.classList.contains('on')) return;
  const idle=now-lastTouch;
  if(user&&idle>ACC.idleLogoutMs){ logout(); saveState.msg='時間が経ったので、ログアウトしました'; render(); }
  else if(dlg&&dlg.type==='stats'&&idle>ACC.statsCloseMs) closeDlg();
  else if(dlg&&(dlg.type==='login'||dlg.type==='register'||dlg.type==='conn'||dlg.type==='verify')&&idle>ACC.statsCloseMs) closeDlg();
}
setInterval(()=>checkIdle(Date.now()),5000);
