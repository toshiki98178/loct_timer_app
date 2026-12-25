const DB="lock-timer-local-v11",VER=1,$=id=>document.getElementById(id);
let db,stream=null,facing="environment",capturedBlob=null,monthCursor=new Date(),toastTimer;
function openDB(){return new Promise((ok,no)=>{const r=indexedDB.open(DB,VER);r.onupgradeneeded=()=>{let d=r.result;if(!d.objectStoreNames.contains("meta"))d.createObjectStore("meta");if(!d.objectStoreNames.contains("photos"))d.createObjectStore("photos",{keyPath:"id",autoIncrement:true});};r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});}
function request(store,mode,method,value,key){return new Promise((ok,no)=>{let s=db.transaction(store,mode).objectStore(store),r=method==="get"?s.get(key):method==="all"?s.getAll():method==="delete"?s.delete(key):key===undefined?s.put(value):s.put(value,key);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});}
const get=(s,k)=>request(s,"readonly","get",null,k),all=s=>request(s,"readonly","all"),put=(s,v,k)=>request(s,"readwrite","put",v,k),del=(s,k)=>request(s,"readwrite","delete",null,k);
function toast(t){$("toast").textContent=t;$("toast").classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").classList.remove("show"),2600);}
function dateText(t){return new Intl.DateTimeFormat("ja-JP",{year:"numeric",month:"long",day:"numeric",hour:"2-digit",minute:"2-digit"}).format(new Date(t));}
function duration(prefix=""){let d=Math.max(0,+$(prefix+"days").value||0),h=Math.max(0,+$(prefix+"hours").value||0),m=Math.max(0,+$(prefix+"minutes").value||0);return (d*1440+h*60+m)*60000;}
async function keyForPhotos(){let k=await get("meta","key");if(!k){k=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);await put("meta",k,"key");}return k;}
async function mosaicData(blob){let bmp=await createImageBitmap(blob),w=12,h=Math.max(8,Math.round(w*bmp.height/bmp.width)),small=document.createElement("canvas");small.width=w;small.height=h;small.getContext("2d").drawImage(bmp,0,0,w,h);let large=document.createElement("canvas");large.width=360;large.height=Math.round(360*h/w);let c=large.getContext("2d");c.imageSmoothingEnabled=false;c.drawImage(small,0,0,large.width,large.height);bmp.close?.();return large.toDataURL("image/jpeg",.48);}
async function encryptPhoto(blob){let key=await keyForPhotos(),iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,await blob.arrayBuffer()),mosaic=await mosaicData(blob);return {cipher,iv:[...iv],type:blob.type||"image/jpeg",mosaic,createdAt:Date.now()};}
async function decryptPhoto(item){let key=await get("meta","key"),data=await crypto.subtle.decrypt({name:"AES-GCM",iv:new Uint8Array(item.iv)},key,item.cipher);return new Blob([data],{type:item.type});}
function stopCamera(){if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;}$("video").srcObject=null;}
async function startCamera(){if(!navigator.mediaDevices?.getUserMedia){toast("HTTPSのSafariで開き、カメラ許可を確認してください");return;}stopCamera();try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:facing},audio:false});$("video").srcObject=stream;await $("video").play();$("cameraPlaceholder").classList.add("hidden");}catch(e){toast("カメラを起動できません。カメラ使用を許可してください");}}
async function openCamera(){capturedBlob=null;$("previewArea").classList.add("hidden");$("cameraDialog").showModal();await startCamera();}
async function capture(){let v=$("video");if(!v.videoWidth){toast("カメラ映像の準備ができていません");return;}let c=document.createElement("canvas");c.width=v.videoWidth;c.height=v.videoHeight;c.getContext("2d").drawImage(v,0,0);let b=await new Promise(resolve=>c.toBlob(resolve,"image/jpeg",.9));if(!b){toast("撮影に失敗しました");return;}capturedBlob=b;try{$("previewImage").src=await mosaicData(b);$("previewArea").classList.remove("hidden");}catch(e){capturedBlob=null;toast("モザイク画像を作成できませんでした");console.error("モザイク生成エラー:",e);return;}stopCamera();}
async function takePhoto(){let n=+$("selfTimer").value;$("takePhoto").disabled=true;if(n){$("cameraCount").classList.remove("hidden");for(let i=n;i>0;i--){$("cameraCount").textContent=i;await new Promise(r=>setTimeout(r,1000));}}$("cameraCount").classList.add("hidden");await capture();$("takePhoto").disabled=false;}
async function savePhoto(){if(!capturedBlob)return;try{let photo=await encryptPhoto(capturedBlob);photo.sessionId=null;await put("photos",photo);capturedBlob=null;$("photoStatus").textContent="写真を1枚保存済み";$("photoStatus").dataset.saved="yes";$("startTimer").disabled=false;$("startTimer").textContent="タイマーを開始";$("cameraDialog").close();toast("写真を暗号化してアプリ内に保存しました");}catch(e){console.error("写真保存エラー:",e);toast("写真を保存できませんでした："+(e?.message||"原因不明"));}}
async function startTimer(){let ms=duration();if(ms<=0)return toast("1分以上の時間を設定してください");if($("photoStatus").dataset.saved!=="yes")return toast("先に写真を撮影・保存してください");if(await get("meta","session"))return toast("すでにタイマーがあります");let now=Date.now(),sessionId=crypto.randomUUID?crypto.randomUUID():String(now);let photos=await all("photos");for(let p of photos){if(!p.sessionId){p.sessionId=sessionId;await put("photos",p);}}await put("meta",{id:sessionId,startAt:now,releaseAt:now+ms,initialDuration:ms,history:[]},"session");await render();toast("新しいタイマーを開始しました");}
function human(ms){let m=Math.ceil(ms/60000),d=Math.floor(m/1440);m%=1440;let h=Math.floor(m/60);return `${d}日 ${h}時間 ${m%60}分`;}
async function extend(){let ms=duration("add");if(ms<=0)return toast("追加する時間を入力してください");let s=await get("meta","session");if(!s||Date.now()>=s.releaseAt)return toast("延長できるタイマーがありません");s.releaseAt+=ms;s.history.push({at:Date.now(),added:ms});await put("meta",s,"session");$("extendDialog").close();render();toast("解除予定日時を延長しました");}
async function archiveCompletedSession(session,photos){
let archives=await get("meta","archives")||[];
let ids=photos.filter(p=>p.sessionId===session.id).map(p=>p.id);
archives.unshift({...session,completedAt:session.releaseAt,photoIds:ids});
await put("meta",archives,"archives");await del("meta","session");
}
async function render(updateArchives=true){
let s=await get("meta","session"),photos=await all("photos"),now=Date.now();
if(s&&!s.id){s.id=crypto.randomUUID?crypto.randomUUID():String(s.startAt);for(let p of photos){if(!p.sessionId){p.sessionId=s.id;await put("photos",p);}}await put("meta",s,"session");}
if(s&&now>=s.releaseAt){await archiveCompletedSession(s,photos);s=null;photos=await all("photos");}
if(!s){
$("setupPanel").classList.remove("hidden");
["calendarPanel","galleryPanel","historyPanel","lockedPhotoPanel"].forEach(id=>$(id).classList.add("hidden"));
$("countdown").textContent="--:--:--";$("releaseText").textContent="タイマーはまだ開始されていません";
$("statusPill").textContent="未開始";$("statusPill").className="status";$("extendOpen").disabled=true;
let pendingPhotos=photos.filter(p=>!p.sessionId);
let hasPendingPhoto=pendingPhotos.length>0;
$("photoStatus").textContent=hasPendingPhoto?`写真を${pendingPhotos.length}枚保存済み`:"新しい写真を撮影してください";
$("photoStatus").dataset.saved=hasPendingPhoto?"yes":"";
$("startTimer").disabled=!hasPendingPhoto;
$("startTimer").textContent=hasPendingPhoto?"タイマーを開始":"写真を撮影してから開始";
if(updateArchives)await renderArchives();return;
}
$("setupPanel").classList.add("hidden");$("calendarPanel").classList.remove("hidden");
let unlocked=now>=s.releaseAt;$("statusPill").textContent=unlocked?"解除済み":"ロック中";$("statusPill").className="status "+(unlocked?"unlocked":"active");
$("releaseText").textContent="解除予定："+dateText(s.releaseAt);$("extendOpen").disabled=unlocked;
let remain=Math.max(0,s.releaseAt-now),sec=Math.floor(remain/1000),d=Math.floor(sec/86400),h=Math.floor(sec%86400/3600),m=Math.floor(sec%3600/60),ss=sec%60;
$("countdown").textContent=unlocked?"UNLOCKED":`${d}日 ${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}:${String(ss).padStart(2,"0")}`;
$("progressBar").style.width=`${Math.min(100,Math.max(0,(1-remain/Math.max(1,s.releaseAt-s.startAt))*100))}%`;
$("lockedPhotoPanel").classList.toggle("hidden",unlocked);if(!unlocked){let p=photos.find(x=>x.sessionId===s.id);if(p?.mosaic)$("lockedMosaic").src=p.mosaic;}
renderCalendar(s);$("historyPanel").classList.toggle("hidden",!s.history.length);
$("historyList").innerHTML=s.history.map(x=>`<div class="history-item"><span>${dateText(x.at)}</span><strong>+${human(x.added)}</strong></div>`).join("");
$("galleryPanel").classList.add("hidden");if(updateArchives)await renderArchives();
}
async function renderArchives(){
let archives=await get("meta","archives")||[],panel=$("archivePanel"),list=$("archiveList");panel.classList.toggle("hidden",!archives.length);list.innerHTML="";
for(let a of archives){let card=document.createElement("div");card.className="archive-card";
let title=document.createElement("strong");title.textContent=`${dateText(a.startAt)} ～ ${dateText(a.releaseAt)}`;
let meta=document.createElement("div");meta.className="muted";meta.textContent=`延長 ${a.history?.length||0}回 · 写真 ${(a.photoIds||[]).length}枚`;
let gallery=document.createElement("div");gallery.className="gallery hidden";
let btn=document.createElement("button");btn.className="button secondary";btn.textContent="過去の写真を見る";
btn.onclick=async()=>{gallery.classList.toggle("hidden");if(!gallery.dataset.loaded){for(let id of (a.photoIds||[])){let p=await get("photos",id);if(!p)continue;try{let img=document.createElement("img");img.src=URL.createObjectURL(await decryptPhoto(p));img.alt="過去の写真";gallery.append(img);}catch(e){}}gallery.dataset.loaded="yes";}};
card.append(title,meta,btn,gallery);list.append(card);
}}
function renderCalendar(s){let y=monthCursor.getFullYear(),m=monthCursor.getMonth(),first=new Date(y,m,1),last=new Date(y,m+1,0),a=new Date(s.startAt),b=new Date(s.releaseAt);a.setHours(0,0,0,0);b.setHours(0,0,0,0);$("monthLabel").textContent=`${y}年 ${m+1}月`;let names=["日","月","火","水","木","金","土"],html=names.map(n=>`<div class="day week">${n}</div>`).join("");for(let i=0;i<first.getDay();i++)html+='<div class="day"></div>';let today=new Date();today.setHours(0,0,0,0);for(let d=1;d<=last.getDate();d++){let date=new Date(y,m,d),t=date.getTime(),c="day";if(t>=a.getTime()&&t<=b.getTime())c+=" range";if(t===a.getTime())c+=" start";if(t===b.getTime())c+=" end";if(t===today.getTime())c+=" today";html+=`<div class="${c}">${d}</div>`;}$("calendar").innerHTML=html;}
$("openCamera").onclick=openCamera;$("closeCamera").onclick=()=>{$("cameraDialog").close();stopCamera();};$("cameraDialog").addEventListener("close",stopCamera);$("takePhoto").onclick=takePhoto;$("savePhoto").onclick=savePhoto;$("retake").onclick=async()=>{$("previewArea").classList.add("hidden");await startCamera();};$("switchCamera").onclick=async()=>{facing=facing==="environment"?"user":"environment";await startCamera();};$("startTimer").onclick=startTimer;$("extendOpen").onclick=()=>$("extendDialog").showModal();$("closeExtend").onclick=()=>$("extendDialog").close();$("confirmExtend").onclick=extend;
$("prevMonth").onclick=async()=>{monthCursor.setMonth(monthCursor.getMonth()-1);let s=await get("meta","session");if(s)renderCalendar(s);};$("nextMonth").onclick=async()=>{monthCursor.setMonth(monthCursor.getMonth()+1);let s=await get("meta","session");if(s)renderCalendar(s);};
(async()=>{try{db=await openDB();if("serviceWorker"in navigator)navigator.serviceWorker.register("./sw.js").catch(()=>{});await render();setInterval(()=>render(false),1000);}catch(e){toast("データベースを初期化できませんでした");console.error(e);}})();
