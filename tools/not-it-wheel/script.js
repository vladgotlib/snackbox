(function(){
const $=id=>document.getElementById(id);
const KEY='notit.v1';
const COLORS=['#ff4b3e','#2d7dff','#9b4dff','#ff8a1f','#ff5fa8','#12b3a3','#46b52a','#c2185b','#0a9bd6','#8d5a2b','#5b5bd6','#e07b00'];
const DEF=['Ariella','Eva','Zachy'];
const SUS=["Shuffling the fairness molecules…","Consulting the ancient sock oracle…","Asking the fridge for its opinion…","Bribes are not accepted…","No peeking. Okay, you can peek…","Rolling a three-sided die…","Warming up the chooser engine…","The wheel sees all…","Doing very serious math…","Calculating maximum fairness…","Whoever groans loudest gets picked. Kidding…","Spinning at top secret speed…","Checking who made the most noise today…","Sending the question to outer space…"];
const VERD=["The wheel has spoken. No take-backsies.","Congratulations? You've been chosen.","The universe has volunteered you.","It's official. The wheel never lies.","Destiny called. It asked for you.","Sorry, the wheel doesn't do refunds.","Chosen fair and square by a very fancy wheel.","Look on the bright side: you're the chosen one."];
const DENY=["Appeal denied. The wheel's decision is final.","The Supreme Wheel has rejected your appeal.","Appeal received. Appeal shredded.","Nice try. The wheel is unmoved.","Your appeal was sent to the complaints department. It's a trash can.","The judges have reviewed the tape. Still you."];
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;

let S={names:DEF.map(n=>({n,on:true,def:true})),task:'',muted:false,tally:{},last:null};
try{const v=JSON.parse(localStorage.getItem(KEY));if(v&&Array.isArray(v.names)&&v.names.length)S=Object.assign(S,v)}catch(e){}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const col=i=>COLORS[i%COLORS.length];
const mod=(a,m)=>((a%m)+m)%m;
const rnd=()=>{try{const a=new Uint32Array(1);crypto.getRandomValues(a);return a[0]/4294967296}catch(e){return Math.random()}};
const pick=L=>L[Math.floor(rnd()*L.length)];
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const active=()=>S.names.map((p,i)=>p.on?{n:p.n,c:col(i)}:null).filter(Boolean);

const box=$('box'),cv=$('wheel'),ctx=cv.getContext('2d'),ptr=$('ptr'),hub=$('hub'),go=$('go'),msgEl=$('msg');
const msg=t=>{msgEl.textContent=t};

/* bulbs */
$('bulbs').innerHTML=Array.from({length:24},(_,i)=>{const a=i/24*Math.PI*2;return `<circle class="b" cx="${(50+46*Math.cos(a)).toFixed(2)}" cy="${(50+46*Math.sin(a)).toFixed(2)}" r="1.9"/>`}).join('');

/* wheel drawing */
let P=24,rot=0,lastPk=0,spinning=false;
function draw(){
  const W=cv.clientWidth;if(!W)return;
  const dpr=Math.min(window.devicePixelRatio||1,2.5);
  cv.width=Math.round(W*dpr);cv.height=Math.round(W*dpr);
  ctx.setTransform(dpr,0,0,dpr,0,0);
  const c=W/2,R=W/2-1;ctx.clearRect(0,0,W,W);
  const act=active(),n=act.length;
  P=n?n*Math.max(1,Math.round(24/n)):24;
  if(!n){
    ctx.beginPath();ctx.arc(c,c,R,0,7);ctx.fillStyle='#d9cfe0';ctx.fill();
  }else{
    const seg=Math.PI*2/n,st=-Math.PI/2;
    act.forEach((p,k)=>{ctx.beginPath();ctx.moveTo(c,c);ctx.arc(c,c,R,st+k*seg,st+(k+1)*seg);ctx.closePath();ctx.fillStyle=p.c;ctx.fill()});
    if(n>1){ctx.strokeStyle='#fff';ctx.lineWidth=Math.max(2,R*.02);act.forEach((p,k)=>{const a=st+k*seg;ctx.beginPath();ctx.moveTo(c,c);ctx.lineTo(c+R*Math.cos(a),c+R*Math.sin(a));ctx.stroke()})}
  }
  const g=ctx.createRadialGradient(c-R*.35,c-R*.45,R*.05,c,c,R);
  g.addColorStop(0,'rgba(255,255,255,.3)');g.addColorStop(.55,'rgba(255,255,255,0)');g.addColorStop(1,'rgba(43,17,64,.25)');
  ctx.beginPath();ctx.arc(c,c,R,0,7);ctx.fillStyle=g;ctx.fill();
  for(let j=0;j<P;j++){const a=-Math.PI/2+j*Math.PI*2/P;ctx.beginPath();ctx.arc(c+R*.93*Math.cos(a),c+R*.93*Math.sin(a),Math.max(2.5,R*.026),0,7);ctx.fillStyle='#fff';ctx.fill();ctx.lineWidth=Math.max(1.2,R*.008);ctx.strokeStyle='#2b1140';ctx.stroke()}
  const label=(t,x,y,fs,align)=>{ctx.font=`${fs}px "Luckiest Guy",Impact,sans-serif`;ctx.textAlign=align;ctx.textBaseline='middle';ctx.lineJoin='round';ctx.lineWidth=fs*.22;ctx.strokeStyle='#2b1140';ctx.strokeText(t,x,y);ctx.fillStyle='#fff';ctx.fillText(t,x,y)};
  if(!n){label("Nobody's in!",c,c-R*.55,R*.13,'center');return}
  /* names run along the rim, tops toward the pegs, so the one under the pointer reads level */
  const seg=Math.PI*2/n,font=fs=>`${fs}px "Luckiest Guy",Impact,sans-serif`;
  const widths=(t,fs)=>{ctx.font=font(fs);return [...t].map(ch=>ctx.measureText(ch).width)};
  const radAt=fs=>R*.86-fs*.55,gap=fs=>fs*.03;
  const fit=t=>{let fs=R*.2;for(let i=0;i<4;i++){const ws=widths(t,fs),tot=ws.reduce((a,b)=>a+b,0)+gap(fs)*(ws.length-1),avail=Math.min(seg,Math.PI*1.6)*radAt(fs)*.8;if(tot<=avail)break;fs*=avail/tot}return fs};
  const L=act.map((p,k)=>{const t=p.n.length>12?p.n.slice(0,11)+'…':p.n;return{t,k,fs:fit(t)}});
  const crowded=Math.min(...L.map(l=>l.fs))<R*.075;
  ctx.lineJoin='round';ctx.strokeStyle='#2b1140';ctx.fillStyle='#fff';
  L.forEach(({t,k,fs})=>{
    const mid=n===1?-Math.PI/2:-Math.PI/2+(k+.5)*seg;
    if(crowded){/* lots of names: fall back to spokes so they stay readable */
      ctx.save();ctx.translate(c,c);ctx.rotate(mid);
      let f=Math.min(R*.17,2*R*.6*Math.sin(seg/2)*.6);ctx.font=font(f);const w=ctx.measureText(t).width;if(w>R*.48)f*=R*.48/w;
      label(t,R*.85,f*.07,f,'right');ctx.restore();return}
    const ws=widths(t,fs),r=radAt(fs),g=gap(fs),tot=ws.reduce((a,b)=>a+b,0)+g*(ws.length-1);
    let a=mid-tot/r/2;const pos=ws.map(w=>{const p=a+w/r/2;a+=(w+g)/r;return p});
    ctx.font=font(fs);ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineWidth=fs*.22;
    [...t].forEach((ch,i)=>{ctx.save();ctx.translate(c,c);ctx.rotate(pos[i]+Math.PI/2);ctx.strokeText(ch,0,-r);ctx.restore()});
    [...t].forEach((ch,i)=>{ctx.save();ctx.translate(c,c);ctx.rotate(pos[i]+Math.PI/2);ctx.fillText(ch,0,-r);ctx.restore()});
  });
}
const setRot=r=>{cv.style.transform=`rotate(${r}deg)`};
const ro=new ResizeObserver(draw);ro.observe(cv);
if(document.fonts){document.fonts.load('40px "Luckiest Guy"').then(draw).catch(()=>{});document.fonts.ready.then(draw).catch(()=>{})}

/* audio */
let AC=null,master=null,noiseBuf=null,lastTk=0;
const can=()=>AC&&!S.muted;
function audioInit(){
  if(S.muted)return;
  if(!AC){try{AC=new(window.AudioContext||window.webkitAudioContext)();master=AC.createGain();master.gain.value=.55;master.connect(AC.destination);const len=AC.sampleRate;noiseBuf=AC.createBuffer(1,len,AC.sampleRate);const d=noiseBuf.getChannelData(0);for(let i=0;i<len;i++)d[i]=Math.random()*2-1}catch(e){AC=null}}
  if(AC&&AC.state==='suspended')AC.resume().catch(()=>{});
}
function noise(t,dur,vol,freq,q){if(!can())return;const s=AC.createBufferSource(),f=AC.createBiquadFilter(),g=AC.createGain();s.buffer=noiseBuf;f.type='bandpass';f.frequency.value=freq;f.Q.value=q;g.gain.setValueAtTime(vol,t);g.gain.exponentialRampToValueAtTime(.001,t+dur);s.connect(f);f.connect(g);g.connect(master);s.start(t);s.stop(t+dur+.05)}
function voice(t,f,d,v,o={}){
  if(!can())return;const g=AC.createGain(),lp=AC.createBiquadFilter();
  g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(v,t+.03);g.gain.setValueAtTime(v,t+Math.max(.04,d-.08));g.gain.exponentialRampToValueAtTime(.001,t+d);
  lp.type='lowpass';lp.frequency.setValueAtTime(o.cut||2600,t);lp.connect(g);g.connect(master);
  [0,8].forEach(dt=>{const os=AC.createOscillator();os.type=o.type||'sawtooth';os.frequency.setValueAtTime(f,t);if(o.to)os.frequency.exponentialRampToValueAtTime(o.to,t+d);os.detune.value=dt;
    if(o.vib){const l=AC.createOscillator(),lg=AC.createGain();l.frequency.value=5.5;lg.gain.value=o.vib;l.connect(lg);lg.connect(os.frequency);l.start(t);l.stop(t+d+.05)}
    os.connect(lp);os.start(t);os.stop(t+d+.05)});
}
/* one wooden clack per peg the pointer hits, so the sound slows exactly as the wheel does */
function tickSnd(){
  if(!can())return;const t=AC.currentTime;if(t-lastTk<.028)return;lastTk=t;
  noise(t,.035,.5,2400+Math.random()*500,1.4);
  const o=AC.createOscillator(),g=AC.createGain();o.type='triangle';o.frequency.setValueAtTime(950,t);o.frequency.exponentialRampToValueAtTime(260,t+.045);
  g.gain.setValueAtTime(.22,t);g.gain.exponentialRampToValueAtTime(.001,t+.05);o.connect(g);g.connect(master);o.start(t);o.stop(t+.06);
}
function fanfare(){if(!can())return;const t=AC.currentTime+.05;[[0,392,.13],[.15,523.25,.13],[.3,659.25,.13],[.45,783.99,.42],[.95,659.25,.15],[1.12,783.99,1.1]].forEach(([o,f,d])=>voice(t+o,f,d,.11));voice(t+1.12,523.25,1.1,.07);voice(t+1.12,659.25,1.1,.07);noise(t+.45,.9,.22,7000,.4);noise(t+1.12,1.6,.3,6500,.4)}
function trombone(){if(!can())return;const t=AC.currentTime+.02;[[0,311.13,.34],[.38,293.66,.34],[.76,277.18,.34],[1.14,261.63,1.1]].forEach(([o,f,d],k)=>voice(t+o,f,d,.12,{cut:1300,vib:k===3?7:0}))}

/* motion */
let flapT;
function tick(){tickSnd();if(reduce)return;ptr.style.transform='rotate(-22deg)';clearTimeout(flapT);flapT=setTimeout(()=>{ptr.style.transform=''},65)}
const eOut4=t=>1-(1-t)**4,eOut3=t=>1-(1-t)**3;
/* The spin buttons stay disabled until this promise settles, so it must always settle: a sound error
   skips that one clack, any other error ends the move, and a backup timer ends it if frames stop
   arriving (a hidden page, or Chrome pausing an iframe it thinks is offscreen). Ending snaps to b,
   so the wheel always lands on the slice that was picked. */
function animate(a,b,dur,ease){return new Promise(res=>{
  const t0=performance.now();let done=false;
  const end=()=>{if(done)return;done=true;clearTimeout(guard);setRot(b);res()};
  const guard=setTimeout(end,dur+1000);
  const step=now=>{
    if(done)return;
    try{
      const t=Math.min(1,(now-t0)/dur),r=a+(b-a)*ease(t);setRot(r);
      const pk=Math.floor(r/(360/P));if(pk!==lastPk){lastPk=pk;try{tick()}catch(e){}}
      if(t<1){requestAnimationFrame(step);return}
    }catch(e){}
    end()};
  requestAnimationFrame(step)})}
let msgT;
function msgCycle(){const L=SUS.slice().sort(()=>rnd()-.5);let i=0;msg(L[i++]);msgT=setInterval(()=>msg(L[i++%L.length]),1150)}
const msgStop=()=>clearInterval(msgT);

function setBusy(b){spinning=b;hub.disabled=go.disabled=b;$('fs').disabled=b;box.classList.toggle('spin',b)}
async function spin(){
  if(spinning)return;
  const act=active(),n=act.length;
  if(!n){msg("Nobody's in! Check at least one name.");return}
  audioInit();setBusy(true);
  const r=box.getBoundingClientRect();if(r.top<0||r.bottom>innerHeight)box.scrollIntoView({behavior:reduce?'auto':'smooth',block:'center'});
  try{
    const seg=360/n,w=Math.floor(rnd()*n);
    const base=rot+360*(reduce?1:5+Math.floor(rnd()*2));
    const rotF=base+mod(-(w+.18+rnd()*.64)*seg-base,360);
    lastPk=Math.floor(rot/(360/P));
    msgCycle();
    if(!reduce){await animate(rot,rot-22,380,eOut3);await animate(rot-22,rotF,5200+rnd()*900,eOut4)}
    else await animate(rot,rotF,1200,eOut3);
    msgStop();
    rot=mod(rotF,360);setRot(rot);
    const idx=Math.floor(mod(-rot,360)/seg)%n;
    celebrate(act[idx]);
  }finally{msgStop();setBusy(false)}
}

/* celebration */
const cf=$('cf'),cx=cf.getContext('2d');let parts=[],cfOn=false;
function confetti(){
  if(reduce)return;const dpr=Math.min(window.devicePixelRatio||1,2),W=innerWidth,H=innerHeight;
  cf.width=W*dpr;cf.height=H*dpr;cx.setTransform(dpr,0,0,dpr,0,0);
  const cols=[...COLORS.slice(0,7),'#ffd23a','#ffffff'],k=H/800+.3;
  for(let i=0;i<160;i++){const left=i%2===0,sp=9+Math.random()*9,a=((left?-62:-118)+(Math.random()*30-15))*Math.PI/180;
    parts.push({x:left?-10:W+10,y:H*.85,vx:Math.cos(a)*sp*(W/1000+.5),vy:Math.sin(a)*sp*k,r:Math.random()*6,vr:(Math.random()-.5)*.4,w:6+Math.random()*8,h:8+Math.random()*10,c:cols[i%cols.length],s:Math.random()<.3,life:0})}
  for(let i=0;i<70;i++)parts.push({x:Math.random()*W,y:-20-Math.random()*H*.4,vx:Math.random()*4-2,vy:2+Math.random()*3,r:Math.random()*6,vr:(Math.random()-.5)*.3,w:6+Math.random()*7,h:8+Math.random()*9,c:cols[i%cols.length],s:Math.random()<.3,life:0});
  if(!cfOn){cfOn=true;requestAnimationFrame(cfStep)}
}
function cfStep(){
  const W=innerWidth,H=innerHeight;cx.clearRect(0,0,W,H);
  parts=parts.filter(p=>p.y<H+40&&p.life<420);
  for(const p of parts){p.life++;p.vy+=.28;p.vx*=.985;p.vy*=.985;p.x+=p.vx;p.y+=p.vy;p.r+=p.vr;
    cx.save();cx.translate(p.x,p.y);cx.rotate(p.r);cx.fillStyle=p.c;
    if(p.s){cx.beginPath();cx.arc(0,0,p.w/2,0,7);cx.fill()}else{const f=Math.abs(Math.cos(p.life*.12));cx.fillRect(-p.w/2,-p.h*f/2,p.w,p.h*f+1)}
    cx.restore()}
  if(parts.length)requestAnimationFrame(cfStep);else{cfOn=false;cx.clearRect(0,0,W,H)}
}
let pending=null,appeals=0,winT;
function celebrate(p){
  try{fanfare()}catch(e){}/* a sound error must not swallow the result */
  confetti();
  box.classList.add('win');clearTimeout(winT);winT=setTimeout(()=>box.classList.remove('win'),2600);
  msg(`The wheel has chosen ${p.n}!`);
  setTimeout(()=>openResult(p),reduce?0:250);
}
function openResult(p){
  pending=p;appeals=0;
  $('rQ').textContent=S.task?`Who has to ${S.task.replace(/[?.!]+$/,'')}?`:'And the chosen one is…';
  const nm=$('rName');nm.textContent=p.n+'!';nm.style.setProperty('--c',p.c);
  $('rV').textContent=pick(VERD);$('rA').textContent='';
  const card=$('card');card.style.animation='none';void card.offsetWidth;card.style.animation='';
  const res=$('res');res.hidden=false;res.scrollTop=0;$('ok').focus({preventScroll:true});
}
function closeResult(accept){
  if($('res').hidden)return;$('res').hidden=true;
  renderList();draw();status();
  if(accept&&pending){S.tally[pending.n]=(S.tally[pending.n]||0)+1;S.last={n:pending.n,t:S.task};save();renderTally();
    msg(S.task?`${pending.n} has to ${S.task.replace(/[?.!]+$/,'')}. Done deal.`:`${pending.n} is on it. Next!`)}
  pending=null;
}
$('ok').addEventListener('click',()=>closeResult(true));
$('redo').addEventListener('click',()=>{closeResult(false);spin()});
$('appeal').addEventListener('click',()=>{
  audioInit();try{trombone()}catch(e){}appeals++;
  $('rA').textContent=appeals>2?'Appeals department is closed for the day.':pick(DENY);
  const card=$('card');card.classList.remove('shake');void card.offsetWidth;card.classList.add('shake');
});
$('res').addEventListener('click',e=>{if(e.target.id==='res')closeResult(true)});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeResult(true)});

/* list, task, tally */
function status(){
  if(spinning)return;const a=active();
  if(!a.length)return msg("Nobody's in! Check at least one name.");
  if(a.length===1)return msg(`Only ${a[0].n} is in. This will be quick.`);
  msg('Nobody volunteered? Hit spin.');
}
function renderList(){
  $('names').innerHTML=S.names.map((p,i)=>`<li class="row${p.on?'':' off'}" style="--c:${col(i)}"><label data-note="${p.on?'':'sitting out'}"><input type="checkbox" id="nm${i}" data-i="${i}"${p.on?' checked':''}><span class="nm">${esc(p.n)}</span></label>${p.def?'':`<button type="button" class="x" data-x="${i}" aria-label="Remove ${esc(p.n)}">×</button>`}</li>`).join('');
}
function renderTally(){
  const max=Math.max(1,...S.names.map(p=>S.tally[p.n]||0));
  $('tally').innerHTML=S.names.map((p,i)=>{const v=S.tally[p.n]||0;return `<li style="--c:${col(i)}"><span>${esc(p.n)}</span><span class="tb"><i style="width:${(v/max*100).toFixed(1)}%"></i></span><span class="tv">${v}</span></li>`}).join('');
  $('last').textContent=S.last?`Last pick: ${S.last.n}${S.last.t?', '+S.last.t:''}`:'No picks yet. A pick counts once someone taps "OK, fine".';
}
function refresh(){save();renderList();renderTally();draw();status()}
$('names').addEventListener('change',e=>{const i=+e.target.dataset.i;if(S.names[i]){S.names[i].on=e.target.checked;refresh()}});
$('names').addEventListener('click',e=>{const b=e.target.closest('[data-x]');if(!b)return;S.names.splice(+b.dataset.x,1);$('hint').textContent='';refresh()});
$('addF').addEventListener('submit',e=>{
  e.preventDefault();const inp=$('newName'),v=inp.value.trim().replace(/\s+/g,' ');const hint=$('hint');
  if(!v){inp.focus();return}
  const ex=S.names.find(p=>p.n.toLowerCase()===v.toLowerCase());
  if(ex){ex.on=true;hint.textContent=`${ex.n} is already on the list. Checked them in.`}
  else if(S.names.length>=12){hint.textContent='The wheel is full. 12 names max.';return}
  else{S.names.push({n:v,on:true});hint.textContent=`${v} joined the wheel. Good luck, ${v}.`}
  inp.value='';refresh();
});
const taskEl=$('task');taskEl.value=S.task||'';
function chips(){document.querySelectorAll('.chip').forEach(c=>c.classList.toggle('on',c.dataset.t===S.task))}
taskEl.addEventListener('input',()=>{S.task=taskEl.value.trim();save();chips()});
$('chips').addEventListener('click',e=>{const c=e.target.closest('.chip');if(!c)return;S.task=S.task===c.dataset.t?'':c.dataset.t;taskEl.value=S.task;save();chips()});
let clearT;
$('clear').addEventListener('click',()=>{const b=$('clear');if(b.dataset.arm){S.tally={};S.last=null;save();renderTally();b.textContent='Clear';delete b.dataset.arm;clearTimeout(clearT);return}
  b.dataset.arm='1';b.textContent='Tap again to clear';clearT=setTimeout(()=>{b.textContent='Clear';delete b.dataset.arm},3000)});
const muteB=$('mute');
function muteUI(){muteB.classList.toggle('is-muted',!!S.muted);muteB.setAttribute('aria-label',S.muted?'Sound off':'Sound on')}
muteB.addEventListener('click',()=>{S.muted=!S.muted;save();muteUI();if(!S.muted)audioInit()});
hub.addEventListener('click',spin);go.addEventListener('click',spin);

renderList();renderTally();chips();muteUI();draw();status();setRot(rot);
})();
