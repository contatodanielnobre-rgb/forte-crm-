// @ts-nocheck — cena imperativa em Three.js (portada da maquete publicada); tipagem relaxada de propósito.
import * as THREE from "three";
import type { OfficeData } from "./data";

const TZ = "America/Fortaleza";
const fmtShort = (iso) => new Date(iso).toLocaleString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const fmtMoney = (n) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const JKEY = { GRUPO_CRIADO: "criar grupo", CONTRATO: "contrato", FORMULARIO: "formulário", ONBOARDING: "onboarding", REUNIOES_SEMANAIS: "reuniões semanais", RELATORIOS: "relatórios", BOAS_VINDAS: "boas-vindas", BRIEFING: "briefing", IMPLEMENTACAO: "implementação", PAGAMENTO: "pagamento" };
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;

/** Monta o escritório dentro de `root` (que já contém a marcação de office.tsx). Devolve update() e destroy(). */
export function mountOffice(root: HTMLElement, initial: OfficeData) {
let data = initial;
const $ = (id) => root.querySelector('[data-o="' + id + '"]');
const cv = $('c'), stage = $('stage');
let alive = true;
const BRAND=0xD91E3A;
const R=new THREE.WebGLRenderer({canvas:cv,antialias:true});
R.setPixelRatio(Math.min(devicePixelRatio,2));R.shadowMap.enabled=true;R.shadowMap.type=THREE.PCFSoftShadowMap;R.outputColorSpace=THREE.SRGBColorSpace;
const S=new THREE.Scene();
const cam=new THREE.OrthographicCamera(-1,1,1,-1,0.1,200);
S.add(new THREE.HemisphereLight(0xfff4e6,0x40404a,3));
const sun=new THREE.DirectionalLight(0xffffff,2.7);sun.position.set(14,26,12);sun.castShadow=true;
sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-18,right:18,top:14,bottom:-14,near:1,far:60});sun.shadow.bias=-.0006;S.add(sun);

const M={};const mat=(c,o={})=>{const k=c+JSON.stringify(o);return M[k]||(M[k]=new THREE.MeshStandardMaterial(Object.assign({color:c,roughness:.8,metalness:0},o)))};
function box(w,h,d,c,x,y,z,p=S,o){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),c.isMaterial?c:mat(c,o));m.position.set(x,y+h/2,z);m.castShadow=m.receiveShadow=true;p.add(m);return m}
function cyl(r1,r2,h,c,x,y,z,seg=16,p=S){const m=new THREE.Mesh(new THREE.CylinderGeometry(r1,r2,h,seg),mat(c));m.position.set(x,y+h/2,z);m.castShadow=m.receiveShadow=true;p.add(m);return m}
function tex(w,h,f){const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');f(g,w,h);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;return t}
function plane(w,h,t,x,y,z,ry=0,glow=true){const m=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial({map:t,toneMapped:false}));m.position.set(x,y,z);m.rotation.y=ry;S.add(m);return m}
const rnd=(a,b)=>a+Math.random()*(b-a);

/* ---------- screens: só dados reais do CRM ---------- */
function scr(title,lines){return tex(256,160,(g,w,h)=>{g.fillStyle='#0d1117';g.fillRect(0,0,w,h);g.fillStyle='#D91E3A';g.fillRect(0,0,w,20);g.fillStyle='#fff';g.font='bold 13px Inter,sans-serif';g.fillText(String(title||''),8,15);
 const [big,...rest]=lines.length?lines:['—'];g.font='bold 26px Inter,sans-serif';g.fillText(String(big).slice(0,16),10,56);
 g.fillStyle='#cfd6e0';g.font='500 14px Inter,sans-serif';rest.slice(0,5).forEach((t,i)=>g.fillText(String(t).slice(0,30),10,84+i*18))})}
const SCREENS=[];
function screenLines(key,d){
 const now=Date.now(),late=d.tasks.filter(t=>t.dueAt&&new Date(t.dueAt).getTime()<now).length;
 switch(key){
  case 'meta':{const a=d.ads;if(!a)return['Sem acesso'];if(a.state==='off')return['Desconectado','Conecte a Meta no','Tráfego Pago'];if(a.state==='error')return['Meta indisponível','confira em','Tráfego Pago'];
   const on=a.rows.filter(r=>r.spend>0),tot=on.reduce((n,r)=>n+r.spend,0);return[fmtMoney(tot),'investidos em 7 dias',`${plural(on.length,'conta','contas')} com gasto`,...on.slice(0,2).map(r=>`${r.name}: ${fmtMoney(r.spend)}`)]}
  case 'clientes':{const ob=d.clients.filter(c=>c.status==='ONBOARDING').length;return[plural(d.clients.length,'cliente','clientes'),'ativos no CRM',`${ob} em onboarding`]}
  case 'leads':{const tot=d.leads.reduce((n,l)=>n+l.n,0);return[plural(tot,'lead','leads'),'no pipeline',...d.leads.filter(l=>l.n).slice(0,3).map(l=>`${l.stage}: ${l.n}`)]}
  case 'agenda':{const a=d.appointments;return a.length?[plural(a.length,'reunião','reuniões'),'nos próximos 7 dias',...a.slice(0,2).map(x=>`${fmtShort(x.startAt)} ${x.title}`)]:['Agenda livre','nenhuma reunião','nos próximos 7 dias']}
  case 'equipe':return[plural(d.tasks.length,'tarefa','tarefas'),'em aberto',late?`${late} atrasada${late>1?'s':''}`:'nenhuma atrasada']
  case 'aprov':{const aj=d.approvals.filter(a=>a.status==='AJUSTES').length;return[plural(d.approvals.length,'post','posts'),'aguardando cliente',`${aj} com ajustes`]}
  case 'pros':{const by=k=>d.prospects.filter(p=>k.includes(p.status)).reduce((n,p)=>n+p.n,0);return[`${by(['ENCONTRADA'])} para abordar`,`${by(['ABORDADA','INTERESSADA'])} em conversa`]}
  case 'fin':{if(d.installments===null)return['Sem acesso'];const at=d.installments.filter(p=>p.status==='ATRASADO');return[plural(d.installments.length,'parcela','parcelas'),'em 15 dias ou atrasadas',at.length?`${at.length} atrasada${at.length>1?'s':''}: ${fmtMoney(at.reduce((n,p)=>n+p.amount,0))}`:'nenhuma atrasada']}
  case 'crm':{const tot=d.leads.reduce((n,l)=>n+l.n,0);return[`${d.clients.length} clientes`,`${tot} leads no pipeline`,`${d.tasks.length} tarefas abertas`]}
 }
 return['—']}
function paintScreens(d){for(const sc of SCREENS){const old=sc.mesh.material.map;sc.mesh.material.map=scr(sc.title,screenLines(sc.key,d));sc.mesh.material.needsUpdate=true;old?.dispose?.()}}

/* ---------- building ---------- */
const FW=26,FD=18;
box(FW+.6,.5,FD+.6,0x1c1c21,0,-.53,0);
const wood=tex(512,512,(g,w,h)=>{for(let i=0;i<16;i++){g.fillStyle=i%2?'#d9b88f':'#d1ae84';g.fillRect(0,i*32,w,32);g.fillStyle='#00000014';for(let k=0;k<4;k++)g.fillRect(((i*137+k*211)%w),i*32,2,32)}});
wood.wrapS=wood.wrapT=THREE.RepeatWrapping;wood.repeat.set(4,3);
const fl=new THREE.Mesh(new THREE.PlaneGeometry(FW,FD),new THREE.MeshStandardMaterial({map:wood,roughness:.85}));fl.rotation.x=-Math.PI/2;fl.receiveShadow=true;S.add(fl);
function rug(w,d,c,x,z){const m=box(w,.02,d,c,x,.005,z);m.castShadow=false}
const WALL=0xe9e6df,WH=3.2;
box(FW,WH,.3,WALL,0,0,-FD/2-.15);box(.3,WH,FD,WALL,-FW/2-.15,0,0);
box(FW,.25,.32,0x2a2a30,0,WH,-FD/2-.15);box(.32,.25,FD,0x2a2a30,-FW/2-.15,WH,0);
// windows on back wall
for(const x of [-9,3.5])box(2.6,1.3,.05,0x9fc7e6,x,1.3,-FD/2+.02,S,{roughness:.2,emissive:0x23445a});
// logo sign on left wall (recepção)
const logoT=tex(512,192,(g,w,h)=>{g.fillStyle='#0a0a0c';g.fillRect(0,0,w,h);g.fillStyle='#D91E3A';g.fillRect(24,36,120,120);g.fillStyle='#fff';g.font='800 100px Archivo,sans-serif';g.fillText('F',50,135);g.font='800 64px Archivo,sans-serif';g.fillText('FORTE',168,110);g.fillStyle='#bbb';g.font='600 26px Inter,sans-serif';g.fillText('COMPANY · NATAL/RN',170,150)});
plane(4,1.5,logoT,-FW/2+.02,1.9,5,Math.PI/2);
// client wall
const clientWall=(data.clients.length?data.clients:[{name:'Sem clientes ativos',service:null,status:''}]).slice(0,8);
const wallCols=['#D91E3A','#10B981','#3B82F6','#F59E0B'];
// até 8 clientes: 2 linhas × 4 colunas, só com nome e serviço reais
clientWall.forEach((c,i)=>plane(1.6,.9,tex(256,144,(g,w,h)=>{const col=wallCols[i%4];g.fillStyle='#111';g.fillRect(0,0,w,h);g.fillStyle=col;g.fillRect(0,0,w,10);g.fillStyle='#fff';g.font='800 28px Archivo,sans-serif';g.fillText(String(c.name).slice(0,15),14,62);g.fillStyle='#aaa';g.font='500 18px Inter,sans-serif';g.fillText(String(c.service||'Serviço a definir').slice(0,22),14,96);if(c.status==='ONBOARDING'){g.fillStyle=col;g.font='700 15px Inter,sans-serif';g.fillText('ONBOARDING',14,126)}}),-FW/2+.02,i<4?2.25:1.25,-2.2+(i%4)*1.75,Math.PI/2));
plane(5.5,.35,tex(512,40,(g)=>{g.fillStyle='#0a0a0c';g.fillRect(0,0,512,40);g.fillStyle='#fff';g.font='700 24px Inter';g.fillText('CLIENTES ATIVOS',12,29)}),-FW/2+.02,2.95,.5,Math.PI/2);

// glass helpers
const glass=mat(0xbfe3ff,{transparent:true,opacity:.22,roughness:.1,depthWrite:false});
function gwall(w,d,x,z){const m=box(w,2.4,d,glass,x,0,z);m.castShadow=false;box(w,.06,d,0x2a2a30,x,2.4,z)}

function desk(x,z,ry,scrKind,title,c=0xf4f4f2){const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=ry;S.add(g);
 box(1.5,.06,.75,c,0,.72,0,g);for(const sx of[-.7,.7])box(.05,.72,.7,0x2a2a30,sx,0,0,g);
 box(.08,.3,.08,0x222,0,.78,-.22,g);const mon=box(.9,.5,.04,0x111,0,1.05,-.22,g);
 const s=new THREE.Mesh(new THREE.PlaneGeometry(.84,.44),new THREE.MeshBasicMaterial({map:scr(title,screenLines(scrKind,data)),toneMapped:false}));s.position.set(0,1.3,-.195);g.add(s);SCREENS.push({mesh:s,key:scrKind,title});
 box(.4,.02,.14,0x333,0,.78,.08,g);
 const ch=new THREE.Group();ch.position.set(0,0,.65);g.add(ch);cyl(.04,.04,.42,0x222,0,0,0,8,ch);box(.5,.08,.5,0x1d1d22,0,.42,0,ch);box(.5,.55,.07,0x1d1d22,0,.5,.24,ch);
 return g}
function plant(x,z,s=1){cyl(.22*s,.17*s,.4*s,0xc9b8a2,x,0,z);const m=new THREE.Mesh(new THREE.IcosahedronGeometry(.42*s,0),mat(0x3f8f4f));m.position.set(x,.75*s,z);m.castShadow=true;S.add(m)}

// Recepção (frente esquerda)
rug(5,3.6,0x2b2b33,-9.5,5.6);
box(2.6,1,.7,BRAND,-9.2,0,3.9);box(2.8,.06,.9,0xf1f1ee,-9.2,1,3.9);
box(2.4,.45,.9,0x3a3a44,-10.5,0,7.2);box(2.4,.6,.25,0x3a3a44,-10.5,.45,7.6);
plant(-12,8,1.2);plant(-7,8);

// Diretoria (fundo esquerda)
rug(4.6,3.6,0x7a1a28,-10,-6.6);
gwall(.1,4.2,-7.5,-6.9);gwall(2.2,.1,-11.8+1.1+.6,-4.8);gwall(1.3,.1,-8.15,-4.8);
const dd=desk(-10,-7.3,0,'crm','CRM Forte',0x3a2a20);
box(2.2,2,.4,0x2f2f36,-11.6+.4,0,-8.6);for(let i=0;i<5;i++)box(.25,.5,.3,[BRAND,0xeeeeee,0x3B82F6,0xF59E0B,0x10B981][i],-12+i*.32+.3,1.1,-8.5);
plane(.9,.28,tex(256,80,g=>{g.fillStyle='#111';g.fillRect(0,0,256,80);g.fillStyle='#fff';g.font='700 34px Inter';g.fillText('Diretoria',20,52)}),-8.6,2.1,-4.74,0);

// Sala de reunião (fundo centro)
rug(6.6,4,0x30303a,-2,-6.7);
gwall(.1,4.2,-5.4,-6.9);gwall(.1,4.2,1.4,-6.9);gwall(3.4,.1,-3.6,-4.8);gwall(1.6,.1,.55,-4.8);
box(4,.08,1.5,0x3a2a20,-2,.74,-6.9);for(const sx of[-1.6,1.6])box(.1,.74,1.2,0x222,-2+sx,0,-6.9);
const meetSeats=[];for(let i=0;i<4;i++){for(const sz of[-1,1]){const x=-3.4+i*.95,z=-6.9+sz*1.05;box(.45,.45,.45,0x1d1d22,x,0,z);meetSeats.push([x,z,sz<0?0:Math.PI])}}
const pauta=data.appointments.length?data.appointments.slice(0,4).map(a=>fmtShort(a.startAt)+' · '+a.title):['Nenhuma reunião nos próximos 7 dias'];
plane(2.8,1.5,tex(512,280,g=>{g.fillStyle='#0d1117';g.fillRect(0,0,512,280);g.fillStyle='#D91E3A';g.fillRect(0,0,512,40);g.fillStyle='#fff';g.font='700 24px Inter,sans-serif';g.fillText('Próximas reuniões (CRM)',16,28);g.font='500 21px Inter,sans-serif';pauta.forEach((t,i)=>g.fillText(String(t).slice(0,38),20,90+i*44))}),-2,1.6,-8.83,0);

// Estúdio (fundo direita)
rug(6,4.2,0x1a1a1f,8.8,-6.6);
gwall(.1,4.2,5.6,-6.9);
box(4.2,2.8,.1,BRAND,9,0,-8.7);
plane(2,.5,tex(256,64,g=>{g.fillStyle='#D91E3A';g.fillRect(0,0,256,64);g.fillStyle='#fff';g.font='800 34px Archivo';g.fillText('ESTÚDIO',52,45)}),9,2.35,-8.64,0);
cyl(.25,.25,.5,0x222,9,0,-7.3);
const ring=new THREE.Mesh(new THREE.TorusGeometry(.38,.05,8,32),new THREE.MeshBasicMaterial({color:0xfff6e0}));ring.position.set(9,1.7,-5.4);S.add(ring);cyl(.03,.03,1.6,0x222,9,0,-5.35,6);
cyl(.03,.03,1.4,0x222,7.9,0,-5.3,6);box(.35,.25,.3,0x111,7.9,1.4,-5.3);
const recL=new THREE.Mesh(new THREE.SphereGeometry(.06,8,8),new THREE.MeshBasicMaterial({color:0xff2020}));recL.position.set(7.9,1.72,-5.18);S.add(recL);
// Creators: influenciadores produzindo o conteúdo da Forte
cyl(.2,.2,.45,0x1d1d22,10.6,0,-7.6,12);
const ring2=new THREE.Mesh(new THREE.TorusGeometry(.26,.035,8,28),new THREE.MeshBasicMaterial({color:0xfff6e0}));ring2.position.set(10.6,1.25,-6.45);S.add(ring2);
cyl(.02,.02,1.0,0x222,10.6,0,-6.42,6);box(.09,.16,.015,0x111,10.6,1.17,-6.44);

// Núcleo de tráfego & dados (centro)
rug(9.4,5.6,0x2c3a44,1.4,1.1);
const deskDefs=[[-1.5,-.2,'meta','Meta Ads'],[.5,-.2,'clientes','Clientes ativos'],[2.5,-.2,'leads','Leads CRM'],[4.5,-.2,'agenda','Agenda'],
 [-1.5,2.6,'equipe','Equipe'],[.5,2.6,'aprov','Aprovações'],[2.5,2.6,'pros','Prospecção'],[4.5,2.6,'fin','Financeiro']];
deskDefs.forEach(d=>desk(d[0],d[1],0,d[2],d[3]));

// Criação / quadro
box(.08,1.4,2.4,0xf8f8f6,12.4,.8,1.6);
const quadro=data.approvals.length?data.approvals.slice(0,3).map(a=>a.client+': '+a.title):['Nada aguardando aprovação'];
plane(2.3,1.3,tex(384,220,g=>{g.fillStyle='#fafaf8';g.fillRect(0,0,384,220);g.fillStyle='#D91E3A';g.font='700 22px Inter,sans-serif';g.fillText('Aprovações em aberto',14,30);g.fillStyle='#222';g.font='500 16px Inter,sans-serif';quadro.forEach((t,i)=>g.fillText(String(t).slice(0,34),14,72+i*42));['#F59E0B','#10B981','#3B82F6'].forEach((c,i)=>{g.fillStyle=c;g.fillRect(330,60+i*44,40,30)})}),12.35,1.5,1.6,-Math.PI/2);
box(.6,.04,.6,0x444,11.6,0,1.6);plant(12,-3.6);plant(-6.6,-1.6,.9);

// Copa (frente direita)
rug(5.6,3.4,0xe6dccb,9.6,6.6);
box(4,.95,.7,0xf1f1ee,9.8,0,7.9);box(4.1,.06,.8,0x2a2a30,9.8,.95,7.9);
box(.7,1.9,.7,0xdcdcdc,12.3,0,7.9);
box(1.4,.06,1.4,0xf1f1ee,9.4,.74,5.8);cyl(.05,.05,.74,0x222,9.4,0,5.8,8);
for(const [x,z] of [[8.5,5.8],[10.3,5.8],[9.4,4.9]])cyl(.2,.2,.45,BRAND,x,0,z,12);
plane(1.4,.4,tex(256,72,g=>{g.fillStyle='#111';g.fillRect(0,0,256,72);g.fillStyle='#F59E0B';g.font='700 34px Inter';g.fillText('Copa · café',20,48)}),9.8,2.2,8.6,Math.PI);
// máquina de espresso, micro-ondas, pia e máquina de gelo
const inox=mat(0xb9bec7,{metalness:.6,roughness:.3});
box(.55,.48,.42,inox,8.6,1.01,7.85);box(.55,.06,.42,0x111,8.6,1.49,7.85);box(.14,.08,.1,0x111,8.55,1.14,7.6);
cyl(.04,.035,.08,0xffffff,8.42,1.01,7.55,10);cyl(.04,.035,.08,BRAND,8.75,1.01,7.55,10);
box(.06,.03,.01,0xff3040,8.78,1.32,7.635,S,{emissive:0xff3040,emissiveIntensity:1.5});
box(.55,.32,.4,0x1d1d22,10.9,1.01,7.9);box(.34,.22,.01,0x2c3e50,10.84,1.06,7.695);
box(.55,.02,.38,inox,11.5,1.0,7.9);cyl(.015,.015,.28,0xb9bec7,11.5,1.01,8.15,6);
box(.7,1.1,.7,inox,7.3,0,7.9);box(.32,.26,.12,0x1d1d22,7.3,.45,7.5);

/* ---------- lazer: fliperama, totó, energéticos e lounge ---------- */
function G(x,z,ry=0){const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=ry;S.add(g);return g}
function gplane(w,h,t,x,y,z,g,rx=0){const m=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial({map:t,toneMapped:false}));m.position.set(x,y,z);m.rotation.x=rx;g.add(m);return m}
const neon=(txt,col,w=512,h=96,size=52)=>tex(w,h,g=>{g.fillStyle='#08080a';g.fillRect(0,0,w,h);g.shadowColor=col;g.shadowBlur=22;g.fillStyle=col;g.font=`800 ${size}px Archivo,Inter,sans-serif`;g.textAlign='center';g.textBaseline='middle';g.fillText(txt,w/2,h/2+2)});
plane(.46,.17,neon('GELO','#7dd3fc',256,96,50),7.3,.92,7.54,Math.PI);
plane(3.2,.5,neon('FORTE CREATORS','#ff2d75',1024,160,92),9,1.75,-8.64,0);
rug(4.4,4.2,0x26262e,-4.6,5.9);
const ARCADE=[];
function arcade(x,z,cor,title){const g=G(x,z,Math.PI/2);
 box(.85,1.75,.72,0x18181c,0,0,0,g);for(const sx of[-.44,.44])box(.03,1.62,.74,cor,sx,.06,0,g);
 box(.85,.1,.36,0x2a2a30,0,.92,.5,g);cyl(.016,.016,.12,0x111,-.2,1.02,.5,6,g);
 const knob=new THREE.Mesh(new THREE.SphereGeometry(.045,10,8),mat(BRAND));knob.position.set(-.2,1.16,.5);g.add(knob);
 [[.04,0xF59E0B],[.15,0x3B82F6],[.26,BRAND]].forEach(([bx,c])=>cyl(.035,.035,.03,c,bx,1.02,.52,10,g));
 ARCADE.push(gplane(.62,.46,tex(256,190,c=>{c.fillStyle='#05060a';c.fillRect(0,0,256,190);c.textAlign='center';c.shadowColor='#7CFFB2';c.shadowBlur=12;c.fillStyle='#7CFFB2';c.font='700 30px monospace';c.fillText(title,128,82);c.fillStyle='#ff4d6d';c.font='700 20px monospace';c.fillText('HI 99.999',128,130)}),0,1.36,.37,g,-.12));
 gplane(.82,.22,neon('FORTE ARCADE','#ff3355'),0,1.63,.372,g)}
arcade(-6.2,5.6,BRAND,'PLAYER 1');arcade(-6.2,6.75,0x3B82F6,'INSERT COIN');
{const g=G(-6.2,4.4,Math.PI/2),cols=[0x22c55e,0x3B82F6,BRAND,0xF59E0B,0xa855f7];
 box(.9,2,.7,0x18181c,0,0,0,g);box(.8,1.5,.02,0xe8f6ff,0,.15,.32,g,{emissive:0xcfefff,emissiveIntensity:.7});
 for(let s=0;s<4;s++){const y=.22+s*.37;box(.78,.02,.5,0xb9bec7,0,y,.06,g);for(let i=0;i<6;i++)cyl(.045,.045,.16,cols[(i+s)%5],-.3+i*.12,y+.02,.2,10,g)}
 box(.84,1.62,.02,glass,0,.1,.36,g).castShadow=false;box(.03,.5,.04,0xb9bec7,.38,.8,.39,g);
 gplane(.86,.24,neon('ENERGY ⚡','#22c55e'),0,1.85,.362,g)}
const TOTO={};
{const g=G(-3.6,6.6,0);box(1.7,.26,1,0x6e4a2c,0,.74,0,g);box(1.52,.02,.84,0x2f8f4e,0,1.0,0,g);box(.02,.021,.84,0xffffff,0,1.0,0,g);
 for(const [x,z] of [[-.76,-.42],[.76,-.42],[-.76,.42],[.76,.42]])box(.09,.74,.09,0x1c1c21,x,0,z,g);
 [[-.6,BRAND,1],[-.42,BRAND,2],[-.25,0x3B82F6,3],[-.08,BRAND,5],[.08,0x3B82F6,5],[.25,BRAND,3],[.42,0x3B82F6,2],[.6,0x3B82F6,1]].forEach(([x,c,n])=>{
  const rod=cyl(.012,.012,1.5,0xc0c4cc,0,0,0,6,g);rod.rotation.x=Math.PI/2;rod.position.set(x,1.07,0);
  const h=cyl(.03,.03,.14,0x111,0,0,0,8,g);h.rotation.x=Math.PI/2;h.position.set(x,1.07,c===BRAND?-.82:.82);
  for(let k=0;k<n;k++)box(.05,.13,.05,c,x,.97,n===1?0:-.3+.6/(n-1)*k,g)});
 TOTO.ball=new THREE.Mesh(new THREE.SphereGeometry(.03,10,8),mat(0xffffff));TOTO.ball.position.set(0,1.04,0);g.add(TOTO.ball)}
rug(5.4,2.8,0x3a3f4b,2,6.1);
{const g=G(2,5.25,0),vel=c=>mat(c,{roughness:.95});
 box(2.5,.28,.9,vel(BRAND),0,.08,0,g);box(2.5,.55,.22,vel(BRAND),0,.36,-.34,g);for(const sx of[-1.25,1.25])box(.2,.45,.9,vel(BRAND),sx,.08,0,g);
 for(const sx of[-.6,.6])box(1.12,.1,.66,vel(0xe23a52),sx,.36,.1,g);
 box(.34,.3,.1,vel(0xF59E0B),-.8,.48,-.18,g);box(.34,.3,.1,vel(0xf1f1ee),.8,.48,-.18,g);
 for(const [x,z] of [[-1.15,-.38],[1.15,-.38],[-1.15,.38],[1.15,.38]])cyl(.03,.02,.08,0x6e4a2c,x,0,z,6,g)}
cyl(.3,.3,.04,0xb07a4a,2,.44,6.45,24);cyl(.05,.08,.44,0x1c1c21,2,0,6.45,8);
for(const [x,c] of [[.15,0xF59E0B],[3.85,0x2DD4BF]])cyl(.3,.32,.42,c,x,0,5.6,20);

/* ---------- agentes ligados ao CRM ---------- */
// gx = coluna por onde o agente sai do corredor (z = AISLE); w = pontos de passagem até o destino (desviando dos móveis)
const P=(x,z,ry,gx,w)=>({x,z,ry,gx:gx??x,w});
const LANE_L=-3.2,LANE_R=5.95,FRONT=7.6;
const ST={
 ops:P(-1.5,.45,Math.PI),traf:P(.5,.45,Math.PI),dados:P(2.5,.45,Math.PI),rel:P(4.5,.45,Math.PI),
 rot:P(-1.5,3.25,Math.PI),soc:P(.5,3.25,Math.PI),pros:P(2.5,3.25,Math.PI),fin:P(4.5,3.25,Math.PI),
 dir:P(-9.3,-6.6,Math.PI*.8,-8.2),studio:P(9,-6.3,0,8.6),cam:P(8.2,-5.6,Math.PI,8.6),quadro:P(11.6,1.6,-Math.PI/2),
 cafe1:P(9,7.2,0,11,[[11,6.85]]),cafe2:P(10.6,7.2,0,11,[[11,6.85]]),recep:P(-9.2,3.1,0),mural:P(-10.6,.4,-Math.PI/2),sofa:P(-10.5,6.6,Math.PI),
 // lazer
 freezer:P(-5.35,4.4,-Math.PI/2,LANE_L,[[LANE_L,4.4]]),
 fliper1:P(-5.35,5.6,-Math.PI/2,LANE_L,[[LANE_L,4.4]]),
 fliper2:P(-5.35,6.75,-Math.PI/2,LANE_L,[[LANE_L,4.4],[-4.9,5.1]]),
 toto_a:P(-3.6,5.75,0,LANE_L,[[LANE_L,4.4]]),
 toto_b:P(-3.6,7.45,Math.PI,LANE_L,[[LANE_L,4.4],[-2.35,5.4],[-2.35,7.45]]),
 sofaAg1:P(1.4,5.4,0,LANE_R,[[LANE_R,FRONT],[1.4,FRONT]]),sofaAg2:P(2.6,5.4,0,LANE_R,[[LANE_R,FRONT],[2.6,FRONT]]),
 puf1:P(.15,5.6,.6,LANE_R,[[LANE_R,FRONT],[.15,FRONT]]),puf2:P(3.85,5.6,-.6,LANE_R,[[LANE_R,FRONT],[3.85,FRONT]]),
 gelo:P(7.3,7.15,0,6.4,[[6.4,6.85]]),banq1:P(8.5,5.8,Math.PI/2),banq2:P(10.3,5.8,-Math.PI/2),
 creator:P(10.6,-7.6,0)
};
meetSeats.forEach((s,i)=>ST['m'+i]=P(s[0],s[1]+(s[2]?-.05:.05),s[2],-2.4));
const DESK=new Set(['ops','traf','dados','rel','rot','soc','pros','fin','dir']);
const SEAT=new Set([...DESK,'sofaAg1','sofaAg2','puf1','puf2','banq1','banq2','creator']);
// pausas: ninguém fica 100% do tempo na mesa
const BRK={fliper1:'Jogando fliperama 🕹️',fliper2:'Jogando fliperama 🕹️',freezer:'Pegando um energético ⚡',toto_a:'Partida de totó ⚽',toto_b:'Partida de totó ⚽',
 sofaAg1:'Descansando no lounge',sofaAg2:'Descansando no lounge',puf1:'Batendo papo no lounge',puf2:'Batendo papo no lounge',
 cafe1:'Tomando um café ☕',cafe2:'Tomando um café ☕',gelo:'Pegando gelo 🧊',banq1:'Lanche na copa',banq2:'Lanche na copa'};
const PLAY=new Set(['fliper1','fliper2','toto_a','toto_b']),DRINK=new Set(['cafe1','cafe2','gelo','freezer','banq1','banq2']);
const I=(text,client,st)=>({text,client:client||'Interno',st});
const isLate=t=>!!t.dueAt&&new Date(t.dueAt).getTime()<Date.now();
const byLate=(a,b)=>Number(isLate(b))-Number(isLate(a));

/** Fila de cada agente, montada só com dados reais do CRM. */
function queues(d){
 const userName=id=>d.users.find(u=>u.id===id)?.name;
 const q={};
 const DEPT_OF={'Operações':'ops','Prospecção':'pros','Tráfego':'traf','Social Media':'soc','Financeiro':'fin','Agenda':'agenda'};
 const cl={};for(const c of d.claude||[]){const dep=DEPT_OF[c.category.replace(/^Claude ·\s*/,'')]||'ops';(cl[dep]=cl[dep]||[]).push(I(`${c.status==='CONCLUIDA'?'Feito':'Aguarda você'}: ${c.title}`,null,null))}
 const isClaude=t=>String(t.category||'').startsWith('Claude ·');
 q.ops=[...d.tasks.filter(t=>!isClaude(t)).sort(byLate).map(t=>I(`${isLate(t)?'Atrasada':'Acompanhando'}: ${t.title}${t.assigneeId?' ('+(userName(t.assigneeId)||'equipe')+')':''}`,t.client,'ops')),
   ...d.journey.map(j=>I(`Jornada: ${plural(j.pending,'etapa pendente','etapas pendentes')}${j.next?' · próxima: '+(JKEY[j.next]||j.next):''}`,j.client,'mural')),
   ...d.contracts.map(c=>I(`Contrato ${c.status==='ENVIADO'?'enviado, aguardando assinatura':'pendente de envio'}`,c.client,'dir'))];
 const fp=d.prospects.reduce((a,p)=>a+(p.status==='ENCONTRADA'?p.n:0),0),ab=d.prospects.reduce((a,p)=>a+(p.status==='ABORDADA'||p.status==='INTERESSADA'?p.n:0),0);
 q.pros=[...(fp?[I(`${plural(fp,'empresa encontrada','empresas encontradas')} para abordar`,null,'pros')]:[]),...(ab?[I(`${plural(ab,'empresa em conversa','empresas em conversa')}`,null,'pros')]:[]),
   ...d.leads.filter(l=>l.n).map(l=>I(`Pipeline · ${l.stage}: ${plural(l.n,'lead','leads')}`,null,l.stage.match(/reuni/i)?'recep':'pros'))];
 const ads=d.ads,num=n=>n.toLocaleString('pt-BR');
 const metaItems=!ads?[]:ads.state==='off'?[I('Meta Ads não conectado',null,'traf')]:ads.state==='error'?[I('Meta Ads indisponível agora — confira em Tráfego Pago',null,'traf')]:
   ads.rows.filter(r=>r.spend>0).map((r,i)=>I(`Meta · 7 dias: ${fmtMoney(r.spend)} · ${r.messages?plural(r.messages,'conversa','conversas'):r.leads?plural(r.leads,'cadastro','cadastros'):num(r.clicks)+' cliques'}${(r.messages||r.leads)?' · '+fmtMoney(r.spend/(r.messages||r.leads))+' cada':''}`,r.name,i%2?'dados':'traf'));
 q.traf=[...metaItems,...d.clients.map((c,i)=>I(`${c.status==='ONBOARDING'?'Onboarding':'Acompanhando'} · ${c.service||'serviço a definir'}`,c.name,i%2?'dados':'traf'))];
 q.soc=d.approvals.map((a,i)=>I(`${a.status==='AJUSTES'?'Ajustes pedidos':'Aguardando o cliente'}: “${a.title}”`,a.client,i%2?'studio':'soc'));
 q.fin=d.installments===null?[I('Sem acesso ao financeiro neste perfil',null,'fin')]:[
   ...d.installments.map(p=>I(`Parcela ${p.status==='ATRASADO'?'atrasada':'a vencer'} ${fmtMoney(p.amount)} · ${fmtShort(p.dueDate).slice(0,5)}`,p.client,'fin')),
   ...d.contracts.map(c=>I(`Contrato ${c.status.toLowerCase()} no financeiro`,c.client,'fin'))];
 q.agenda=d.appointments.map((a,i)=>I(`${fmtShort(a.startAt)} · ${a.title}${a.owner?' · '+a.owner:''}`,a.client,'m'+(1+i%3)));
 for(const u of d.users)q['u:'+u.id]=d.tasks.filter(t=>t.assigneeId===u.id&&!t.agentId).sort(byLate).map(t=>I((isLate(t)?'Atrasada: ':'')+t.title+(t.dueAt?` · até ${fmtShort(t.dueAt).slice(0,5)}`:''),t.client,null));
 if(!(d.team||[]).length){for(const k of Object.keys(cl))q[k]=[...cl[k],...(q[k]||[])];return q}
 // time real: tarefas de cada agente (fluxos + rotinas do Claude) primeiro, depois o que ele acompanha no CRM
 const TS={PENDENTE:'Na fila',EM_ANDAMENTO:'Em execução',CONCLUIDA:'Concluída'};
 const r={};const by=k=>(r[k]=r[k]||[]);
 for(const t of d.teamTasks||[]){const late=t.status!=='CONCLUIDA'&&t.dueAt&&new Date(t.dueAt).getTime()<Date.now();by(t.agentKey).push(I(`${late?'Atrasada':TS[t.status]||t.status}: ${t.title}`,t.client||t.lead,null))}
 const opsT=d.tasks.filter(t=>!isClaude(t)&&!t.agentId).sort(byLate).map(t=>I(`${isLate(t)?'Atrasada':'Acompanhando'}: ${t.title}${t.assigneeId?' ('+(userName(t.assigneeId)||'equipe')+')':''}`,t.client,'ops'));
 by('gestor_projetos').push(...opsT,...d.contracts.map(c=>I(`Contrato ${c.status==='ENVIADO'?'enviado, aguardando assinatura':'pendente de envio'}`,c.client,'dir')),...d.journey.map(j=>I(`Jornada: ${plural(j.pending,'etapa pendente','etapas pendentes')}${j.next?' · próxima: '+(JKEY[j.next]||j.next):''}`,j.client,'mural')));
 by('sdr').push(...(q.pros||[]).filter(i=>!/reuni|proposta|negocia/i.test(i.text)));
 by('closer').push(...d.leads.filter(l=>l.n&&/reuni|proposta|negocia/i.test(l.stage)).map(l=>I(`Pipeline · ${l.stage}: ${plural(l.n,'lead','leads')}`,null,'recep')));
 by('gestor_trafego').push(...metaItems);
 by('customer_success').push(...d.clients.map((c,i)=>I(`${c.status==='ONBOARDING'?'Onboarding':'Acompanhando'} · ${c.service||'serviço a definir'}`,c.name,i%2?'rot':'mural')));
 by('social_media').push(...(q.soc||[]));
 by('financeiro').push(...(q.fin||[]));
 by('agendamento').push(...(q.agenda||[]));
 const ceo=(d.team||[]).find(m=>m.key==='ceo_humano');if(ceo&&ceo.userId)by('ceo_humano').push(...(q['u:'+ceo.userId]||[]));
 return r}

const DEPTS=[
 {id:'ops',n:'Head de Operações',r:'IA · tarefas, jornada e contratos',c:'#D91E3A',home:'ops',idle:'cafe1'},
 {id:'pros',n:'Prospecção',r:'IA · prospecção e pipeline',c:'#38BDF8',home:'pros',idle:'recep'},
 {id:'traf',n:'Tráfego & Clientes',r:'IA · Meta Ads e clientes ativos',c:'#3B82F6',home:'traf',idle:'cafe2'},
 {id:'soc',n:'Social Media',r:'IA · aprovações de conteúdo',c:'#E879F9',home:'soc',idle:'quadro'},
 {id:'fin',n:'Financeiro',r:'IA · parcelas e contratos',c:'#A3E635',home:'fin',idle:'cafe1'},
 {id:'agenda',n:'Agenda',r:'IA · reuniões dos próximos 7 dias',c:'#F59E0B',home:'rel',idle:'sofa'},
];
const HUMAN_SEATS=['rot','dados','cam','mural'];
const skins=[0xf2c9a5,0xc68e6a,0x8d5a3b,0xe8b98f,0xa86f4c,0xf0c8a0,0xd09a70,0xd9a77f,0xb07a55];
const hairs=[0x2a1a10,0x111111,0x5a3a20,0x111111,0x7a4a2a,0x222222,0x3a2a1a,0x1a1208,0x4a2a10];
function person(color,skin,hair){const g=new THREE.Group();
 const legs=[-.09,.09].map(x=>{const l=new THREE.Group();l.position.set(x,.5,0);box(.13,.5,.15,0x24242b,0,-.5,0,l);g.add(l);return l});
 box(.42,.5,.26,color,0,.5,0,g);box(.44,.08,.28,0x1d1d22,0,.5,0,g);
 const arms=[-.27,.27].map(x=>{const a=new THREE.Group();a.position.set(x,.95,0);box(.11,.44,.13,color,0,-.44,0,a);g.add(a);return a});
 const h=new THREE.Mesh(new THREE.SphereGeometry(.2,16,12),mat(skin));h.position.y=1.22;g.add(h);
 const hr=new THREE.Mesh(new THREE.SphereGeometry(.215,16,8,0,Math.PI*2,0,Math.PI*.5),mat(hair));hr.position.y=1.25;hr.rotation.x=-.25;g.add(hr);
 g.traverse(o=>{if(o.isMesh)o.castShadow=true});return {g,legs,arms}}

const AG=[];
const labels=$('labels');
function addAgent(a,i){Object.assign(a,person(new THREE.Color(a.c).getHex(),skins[i%skins.length],hairs[i%hairs.length]));
 const s=ST[a.home];a.g.position.set(s.x,0,s.z);a.g.rotation.y=s.ry;S.add(a.g);a.g.traverse(o=>o.userData.ag=a);
 a.path=[];a.state='work';a.at=a.home;a.k=-1;a.items=[];a.task=null;a.until=0;a.since=Date.now();a.brk=null;a.pauseAt=performance.now()+rnd(15000,90000);
 const d=document.createElement('div');d.className='lb';d.innerHTML=`<span class="d" style="background:${a.c}"></span>`;d.append(a.n);d.onclick=()=>select(a);labels.appendChild(d);a.lb=d;AG.push(a)}
// Time real do Forte OS (humanos e IA). Sem catálogo aplicado, cai na visão antiga por departamento.
const SEATS={ceo_humano:['dir','dir','#f1f1ee'],gestor_projetos:['ops','cafe1','#D91E3A'],gestor_trafego:['traf','cafe2','#3B82F6'],sdr:['pros','recep','#38BDF8'],
 social_media:['soc','quadro','#E879F9'],financeiro:['fin','cafe1','#A3E635'],agendamento:['rel','sofa','#F59E0B'],closer:['dados','recep','#FB7185'],customer_success:['rot','mural','#2DD4BF']};
const team=data.team||[];
const isCreator=k=>/creator|influenc/i.test(String(k||''));
if(team.length){let extra=0;team.forEach((m,i)=>{const s=SEATS[m.key]||(isCreator(m.key)?['creator','freezer','#E879F9']:null)||[HUMAN_SEATS[extra%HUMAN_SEATS.length],HUMAN_SEATS[extra++%HUMAN_SEATS.length],'#94A3B8'];
  addAgent({id:m.key,key:m.key,n:m.key==='ceo_humano'?'Daniel · CEO':m.key==='closer'?'Daniel · Closer':m.name,r:`${m.kind==='HUMANO'?'Humano':'IA'} · ${m.roleTitle}`,c:s[2],home:s[0],idle:s[1],human:m.kind==='HUMANO',status:m.status,statusLabel:m.statusLabel,stats:m.stats},i)})}
else{DEPTS.forEach((a,i)=>addAgent({...a,human:false},i));
 const humans=[...data.users].sort((a,b)=>(a.name.startsWith('Daniel')?-1:0)-(b.name.startsWith('Daniel')?-1:0));
 let hs=0;humans.forEach((u,i)=>{const home=u.name.startsWith('Daniel')&&!AG.some(x=>x.home==='dir')?'dir':HUMAN_SEATS[hs++%HUMAN_SEATS.length];
  addAgent({id:'u:'+u.id,n:u.name.split(' ')[0]+(home==='dir'?' · CEO':''),r:'Equipe · '+u.role.toLowerCase(),c:home==='dir'?'#f1f1ee':'#94A3B8',home,idle:home,human:true},DEPTS.length+i)})}
// Creator do estúdio (cenografia): some se o time do Forte OS já tiver um creator/influenciador de verdade
const NPC=[];
if(!team.some(m=>isCreator(m.key))){const c=person(0xE879F9,0xd09a70,0x111111);c.g.position.set(10.6,-.08,-7.6);S.add(c.g);c.legs.forEach(l=>l.rotation.x=-1.4);
 box(.08,.15,.012,0x111,0,-.6,.09,c.arms[1],{emissive:0x60a5fa,emissiveIntensity:.6});
 const lb=document.createElement('div');lb.className='lb';lb.style.cursor='default';lb.title='Creators da Forte produzindo conteúdo';lb.innerHTML='<span class="d" style="background:#E879F9"></span>';lb.append('Creator · Conteúdo');labels.appendChild(lb);
 NPC.push({g:c.g,lb,arms:c.arms})}

const bub=document.createElement('div');bub.className='bub';bub.hidden=true;labels.appendChild(bub);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const SL={work:['Trabalhando','p-work'],walk:['A caminho','p-walk'],meet:['Em reunião','p-meet'],free:['Sem pendências','p-break'],tasks:['Com tarefas','p-work'],
 TRABALHANDO:['Trabalhando','p-work'],AGUARDANDO:['Aguardando informação','p-walk'],BLOQUEADO:['Bloqueado','p-bad'],DISPONIVEL:['Disponível','p-meet'],CONCLUIDO:['Concluído','p-work'],INATIVO:['Inativo','p-break']};
const ago=t=>{const s=Math.round((Date.now()-t)/1000);return s<5?'agora':s<60?`há ${s}s`:`há ${Math.round(s/60)} min`};
function stateOf(a){if(a.status)return a.status;if(!a.items.length)return'free';if(a.human)return'tasks';if(a.state==='walk')return'walk';if(String(a.at).startsWith('m'))return'meet';return'work'}
let sel=null,filt='Todos';
const matches=a=>filt==='Todos'||a.items.some(it=>it.client===filt);
function renderFilter(){const f=$('fc');const opts=['Todos',...new Set([...data.clients.map(c=>c.name),...Object.values(queues(data)).flat().map(i=>i.client)])];
 if(!opts.includes(filt))filt='Todos';f.innerHTML=opts.map(o=>`<option${o===filt?' selected':''}>${esc(o)}</option>`).join('')}
function renderList(){const L=AG.filter(matches);
 $('list').innerHTML=L.length?L.map(a=>{const s=SL[stateOf(a)];const n=a.items.length;const cur=a.task&&a.items.length?a.task:null;
  return`<button class="card${sel===a?' sel':''}" data-id="${esc(a.id)}"><span class="av" style="background:${a.c}">${esc(a.n[0])}</span>
  <span class="nm">${esc(a.n)}<span class="pill ${s[1]}">${s[0]}</span></span><span class="role">${esc(a.r)} · ${a.stats?`${plural(a.stats.open,'tarefa aberta','tarefas abertas')}${a.stats.overdue?` · <b class="late">${a.stats.overdue} atrasada${a.stats.overdue>1?'s':''}</b>`:''}${a.stats.doneToday?` · ${a.stats.doneToday} feita${a.stats.doneToday>1?'s':''} em 24 h`:''}`:plural(n,'item','itens')}</span>
  <span class="task">${cur?`<i>›</i> ${esc(cur.text)}<span class="tag">${esc(cur.client)}</span> <span class="role">· ${ago(a.since)}</span>`:'<span class="role">Nada em aberto no CRM</span>'}</span>
  ${sel===a&&n>1?`<ul class="q">${a.items.map(it=>`<li>${esc(it.text)} <span class="tag">${esc(it.client)}</span></li>`).join('')}</ul>`:''}</button>${sel===a&&a.key?`<a class="lnk" href="/forte-os/agentes/${encodeURIComponent(a.key)}">Abrir o painel de ${esc(a.n)} →</a>`:''}`}).join(''):'<p class="role" style="padding:12px">Nada em aberto para este cliente no CRM.</p>';
 const act=AG.filter(a=>a.items.length).length,tot=AG.reduce((n,a)=>n+(a.human?0:a.items.length),0);
 $('st').innerHTML=`<b>${act}</b> de ${AG.length} com demandas · <b>${tot}</b> itens em aberto`;
 AG.forEach(a=>a.lb.classList.toggle('dim',!matches(a)))}
function renderFeed(){$('feed').innerHTML=data.feed.length?data.feed.map(f=>`<li><time>${esc(fmtShort(f.at))}</time><span>${String(f.entity||'').startsWith('claude')?'<b>Claude</b> · ':f.user?`<b>${esc(f.user.split(' ')[0])}</b> · `:''}${esc(f.summary)}</span></li>`).join(''):'<li><span></span><span class="role">Sem registros recentes.</span></li>';
 $('upd').textContent='Atualizado às '+new Date(data.loadedAt).toLocaleTimeString('pt-BR',{timeZone:TZ,hour:'2-digit',minute:'2-digit'})}
$('list').onclick=e=>{const b=e.target.closest('.card');if(b)select(AG.find(a=>a.id===b.dataset.id))};
$('fc').onchange=e=>{filt=e.target.value;renderList()};
function tab(f){$('tA').setAttribute('aria-selected',String(!f));$('tF').setAttribute('aria-selected',String(f));$('list').hidden=f;$('feed').hidden=!f}
$('tA').onclick=()=>tab(false);$('tF').onclick=()=>tab(true);
function select(a){sel=sel===a?null:a;AG.forEach(x=>x.lb.classList.toggle('sel',x===sel));renderList();if(sel){tgtGoal.set(sel.g.position.x,0,sel.g.position.z);zoomGoal=Math.max(zoomGoal,1.8)}}

/* ---------- simulação de movimento sobre a fila real ---------- */
const AISLE=-1.4;
function go(a,key){const A=ST[a.at],B=ST[key];a.path=[...(A.w?[...A.w].reverse():[]),[A.gx,AISLE],[B.gx,AISLE],...(B.w||[]),[B.x,B.z]];if(!String(a.at).startsWith('m')&&!['dir','studio','cam'].includes(a.at))a.path.unshift([A.x,A.z+(SEAT.has(a.at)?.5:0)]);a.state='walk';a.dest=key}
const taken=(a,st)=>AG.some(o=>o!==a&&(o.at===st||o.dest===st));
const onBreak=()=>AG.filter(o=>o.brk).length,maxBreak=()=>Math.max(1,Math.round(AG.length*.3));
const canPause=o=>!o.brk&&o.state!=='walk'&&!String(o.at).startsWith('m');
function startBreak(a,st){a.brk=st;go(a,st)}
/** Pausa "humana" (café, gelo, energético, fliperama, totó, lounge): a cada 1,5–2,5 min, no máx. ~30% do time fora da mesa. */
function tryBreak(a){
 const now=performance.now();if(now<a.pauseAt||!canPause(a)||onBreak()>=maxBreak())return false;
 const free=Object.keys(BRK).filter(s=>s!=='toto_b'&&!taken(a,s));
 let st=free[Math.floor(Math.random()*free.length)];
 if(st==='toto_a'){ // totó só em dupla: chama alguém que também pode pausar
  const mate=!taken(a,'toto_b')&&AG.find(o=>o!==a&&canPause(o)&&now>o.pauseAt-60000);
  if(mate){startBreak(mate,'toto_b');mate.pauseAt=now+rnd(80000,160000)}else st=free.filter(s=>s!=='toto_a')[0]}
 if(!st){a.pauseAt=now+rnd(20000,40000);return false}
 startBreak(a,st);return true}
function nextTask(a){
 if(a.brk){a.brk=null;a.pauseAt=performance.now()+rnd(80000,160000);if(a.human&&a.at!==a.home){go(a,a.home);return}}
 else if(tryBreak(a))return;
 // movimento só para quem tem execução real registrada agora; os demais ficam no posto (ou na copa, se inativos/concluídos)
 if(a.status&&a.status!=='TRABALHANDO'){const st=(a.status==='INATIVO'||a.status==='CONCLUIDO')&&!taken(a,a.idle)?a.idle:a.home;if(st!==a.at&&!a.human&&a.state!=='walk')go(a,st);
  if(a.items.length){a.k=(a.k+1)%a.items.length;a.task=a.items[a.k];a.since=Date.now()}else a.task=null;a.until=performance.now()+12000;renderList();return}
 if(!a.items.length){a.task=null;const st=taken(a,a.idle)?a.home:a.idle;if(st!==a.at&&!a.human)go(a,st);a.until=performance.now()+30000;return}
 a.k=(a.k+1)%a.items.length;a.task=a.items[a.k];a.since=Date.now();
 let st=a.human?a.home:(a.task.st||a.home);if(taken(a,st)){if(String(st).startsWith('m'))st='m'+[0,1,2,3,4,5,6,7].find(i=>!taken(a,'m'+i));else st=a.home}
 if(st===a.at||a.human){a.until=performance.now()+(a.human?9000:rnd(10000,16000));showBub(a)}else go(a,st);renderList()}
let bubA=null,bubT=0;function showBub(a){if(!a.task&&!a.brk)return;bubA=a;bubT=performance.now()+4200}
const bubText=a=>a.brk&&a.at===a.brk?BRK[a.brk]:a.task?.text;
function update(d){data=d;paintScreens(d);const q=queues(d);AG.forEach(a=>{const m=(d.team||[]).find(x=>x.key===a.key);if(m){a.status=m.status;a.stats=m.stats}const old=a.task?.text;a.items=q[a.id]||[];const k=a.items.findIndex(i=>i.text===old);a.k=k>=0?k-1:-1;if(k<0&&!a.brk){a.until=0}});renderFilter();renderList();renderFeed()}
const tmp=new THREE.Vector3();
function step(a,dt,now){const g=a.g;
 if(a.state==='walk'){const p=a.path[0];if(!p){a.state='work';a.at=a.dest;a.dest=null;g.rotation.y=ST[a.at].ry;a.until=now+(a.brk?rnd(18000,40000):rnd(10000,16000));showBub(a);renderList();return}
  const dx=p[0]-g.position.x,dz=p[1]-g.position.z,d=Math.hypot(dx,dz),sp=1.7*dt;
  if(d<sp){g.position.x=p[0];g.position.z=p[1];a.path.shift()}else{g.position.x+=dx/d*sp;g.position.z+=dz/d*sp;let df=Math.atan2(dx,dz)-g.rotation.y;df=Math.atan2(Math.sin(df),Math.cos(df));g.rotation.y+=df*Math.min(1,dt*10)}
  const w=Math.sin(now/110);a.legs[0].rotation.x=w*.6;a.legs[1].rotation.x=-w*.6;a.arms[0].rotation.x=-w*.5;a.arms[1].rotation.x=w*.5;g.position.y=Math.abs(Math.cos(now/110))*.04}
 else{const seat=SEAT.has(a.at)||String(a.at).startsWith('m');g.position.y+=((seat?-.08:0)-g.position.y)*.2;a.legs.forEach(l=>l.rotation.x+=((seat?-1.4:0)-l.rotation.x)*.2);
  const at=String(a.at),typing=DESK.has(at)&&a.items.length;let l0,l1;
  if(typing){l0=-1.1+Math.sin(now/90)*.08;l1=-1.1+Math.cos(now/80)*.08}
  else if(PLAY.has(at)){l0=-1.05+Math.sin(now/70)*.18;l1=-1.05+Math.cos(now/55)*.18}
  else if(DRINK.has(at)){l0=Math.sin(now/700)*.05;l1=-1.75+Math.sin(now/1100)*.2}
  else{l0=Math.sin(now/700)*.05;l1=at==='quadro'?-2.2+Math.sin(now/300)*.2:-Math.sin(now/700)*.05}
  a.arms[0].rotation.x=l0;a.arms[1].rotation.x=l1;
  if(now>a.until)nextTask(a)}}

/* ---------- câmera ---------- */
let theta=Math.PI/4,phi=.62,zoom=1,zoomGoal=innerWidth<600?1.45:1.15,thetaGoal=theta;const tgt=new THREE.Vector3(),tgtGoal=new THREE.Vector3();
function resize(){const w=stage.clientWidth,h=stage.clientHeight;if(!w||!h)return;R.setSize(w,h,false);const asp=w/h,v=Math.max(8.5,16.5/asp);cam.left=-v*asp;cam.right=v*asp;cam.top=v;cam.bottom=-v;cam.updateProjectionMatrix()}
const ro=new ResizeObserver(resize);ro.observe(stage);
function placeCam(){cam.zoom=zoom;cam.updateProjectionMatrix();const r=60;cam.position.set(tgt.x+r*Math.cos(phi)*Math.sin(theta),r*Math.sin(phi),tgt.z+r*Math.cos(phi)*Math.cos(theta));cam.lookAt(tgt)}
function pan(dx,dy){const s=1/(zoom*40);tgtGoal.x+=(-dx*Math.cos(theta)-dy*Math.sin(theta))*s;tgtGoal.z+=(dx*Math.sin(theta)-dy*Math.cos(theta))*s;tgtGoal.x=Math.max(-13,Math.min(13,tgtGoal.x));tgtGoal.z=Math.max(-9,Math.min(9,tgtGoal.z))}
let drag=null;const pts=new Map();
cv.addEventListener('contextmenu',e=>e.preventDefault());
cv.addEventListener('pointerdown',e=>{cv.setPointerCapture(e.pointerId);pts.set(e.pointerId,[e.clientX,e.clientY]);drag={b:e.button===2||e.shiftKey,moved:0,d:0};cv.style.cursor='grabbing'});
cv.addEventListener('pointermove',e=>{if(!drag||!pts.has(e.pointerId))return;const prev=pts.get(e.pointerId);pts.set(e.pointerId,[e.clientX,e.clientY]);
 if(pts.size===2){const [p1,p2]=[...pts.values()];const d=Math.hypot(p1[0]-p2[0],p1[1]-p2[1]);if(drag.d)zoomGoal=Math.max(.6,Math.min(3.5,zoomGoal*d/drag.d));drag.d=d;drag.moved=99;return}
 const dx=e.clientX-prev[0],dy=e.clientY-prev[1];drag.moved+=Math.abs(dx)+Math.abs(dy);
 if(drag.b)pan(dx,dy);else{thetaGoal-=dx*.006;phi=Math.max(.35,Math.min(1.25,phi+dy*.004))}});
cv.addEventListener('pointerup',e=>{pts.delete(e.pointerId);cv.style.cursor='grab';if(drag&&drag.moved<5&&!pts.size)pick(e);if(!pts.size)drag=null});
cv.addEventListener('wheel',e=>{e.preventDefault();zoomGoal=Math.max(.6,Math.min(3.5,zoomGoal*(e.deltaY>0?.9:1.1)))},{passive:false});
const ray=new THREE.Raycaster();
function pick(e){const r=cv.getBoundingClientRect();ray.setFromCamera({x:(e.clientX-r.left)/r.width*2-1,y:-(e.clientY-r.top)/r.height*2+1},cam);const h=ray.intersectObjects(AG.map(a=>a.g),true).find(i=>i.object.userData.ag);if(h)select(h.object.userData.ag)}
const B=(id,f)=>{$(id).onclick=f};
B('bZi',()=>zoomGoal=Math.min(3.5,zoomGoal*1.25));B('bZo',()=>zoomGoal=Math.max(.6,zoomGoal/1.25));
B('bRl',()=>thetaGoal+=Math.PI/4);B('bRr',()=>thetaGoal-=Math.PI/4);
B('bUp',()=>pan(0,80));B('bDn',()=>pan(0,-80));B('bL',()=>pan(80,0));B('bR',()=>pan(-80,0));
B('bR0',()=>{tgtGoal.set(0,0,0);zoomGoal=innerWidth<600?1.45:1.15;thetaGoal=Math.PI/4;phi=.62;if(sel)select(sel)});

/* ---------- laço ---------- */
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
let last=performance.now(),raf=0;
function frame(now){if(!alive)return;const dt=Math.min(.05,(now-last)/1000);last=now;
 AG.forEach(a=>step(a,dt,now));
 if(sel)tgtGoal.set(sel.g.position.x,0,sel.g.position.z);
 const k=reduce?1:Math.min(1,dt*6);tgt.lerp(tgtGoal,k);zoom+=(zoomGoal-zoom)*k;theta+=(thetaGoal-theta)*k;
 recL.visible=Math.floor(now/600)%2===0;
 ARCADE.forEach((s,i)=>s.material.color.setScalar(.78+.22*Math.abs(Math.sin(now/90+i*2))));
 const jogo=AG.some(o=>o.at==='toto_a'&&o.state!=='walk')&&AG.some(o=>o.at==='toto_b'&&o.state!=='walk');
 if(jogo)TOTO.ball.position.set(Math.sin(now/520)*.62,1.04,Math.sin(now/330)*.32);
 for(const n of NPC){n.arms[1].rotation.x=-1.85+Math.sin(now/650)*.08;n.arms[0].rotation.x=-.5+Math.sin(now/380)*.35;n.g.rotation.y=Math.sin(now/1500)*.12}
 placeCam();R.render(S,cam);
 const w=stage.clientWidth,h=stage.clientHeight;
 const put=(el,g,y)=>{tmp.set(g.position.x,y,g.position.z).project(cam);el.style.left=((tmp.x+1)/2*w)+'px';el.style.top=((1-tmp.y)/2*h)+'px'};
 // etiquetas: posição na tela e, se encostarem em outra, sobem até ficar livres
 const placed=[];
 [...AG,...NPC].map(a=>{tmp.set(a.g.position.x,1.7,a.g.position.z).project(cam);return{a,x:(tmp.x+1)/2*w,y:(1-tmp.y)/2*h,z:tmp.z,wd:a.lb.offsetWidth||90,ht:a.lb.offsetHeight||20}})
  .sort((p,q)=>q.y-p.y)
  .forEach(p=>{let y=p.y;for(let n=0;n<12;n++){const hit=placed.find(o=>Math.abs(o.x-p.x)<(o.wd+p.wd)/2+4&&Math.abs(o.y-y)<(o.ht+p.ht)/2+2);if(!hit)break;y=hit.y-(hit.ht+p.ht)/2-3}
   placed.push({...p,y});p.a.lb.style.left=p.x+'px';p.a.lb.style.top=y+'px';p.a.lb.style.zIndex=String(Math.round((1-p.z)*1000))});
 const ba=sel||((now<bubT)?bubA:null);const bt=ba&&bubText(ba);if(bt){bub.hidden=false;bub.textContent=bt;put(bub,ba.g,2.25);bub.style.zIndex='5000'}else bub.hidden=true;
 raf=requestAnimationFrame(frame)}
const tick=setInterval(()=>renderList(),5000);
resize();update(data);raf=requestAnimationFrame(frame);
return {update,destroy(){alive=false;cancelAnimationFrame(raf);clearInterval(tick);ro.disconnect();R.dispose();S.traverse(o=>{o.geometry?.dispose?.();const m=o.material;if(m){m.map?.dispose?.();m.dispose?.()}});labels.innerHTML=''}};
}
