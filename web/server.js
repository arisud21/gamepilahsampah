"use strict";
/* Server Pilah Sampah. Tanpa paket tambahan: cukup Node.js 18 ke atas.
   PORT, DATA_DIR, ADMIN_PIN (PIN awal), PROXY=1 (bila di belakang proxy/hosting). */
const http=require("http"),fs=require("fs"),path=require("path"),os=require("os"),zlib=require("zlib"),crypto=require("crypto"),{pipeline}=require("stream");
const PORT=+process.env.PORT||3000, DIR=process.env.DATA_DIR||path.join(__dirname,"data"), PUBLIK=path.join(__dirname,"public"), BERKAS=path.join(DIR,"isi.json");
const AWAL=JSON.parse(fs.readFileSync(path.join(__dirname,"isi-awal.json"),"utf8")), PERAN=AWAL.peran, BATAS_PEMAIN=300, BATAS_RUANG=500;
const JAM=3600e3, token=()=>crypto.randomBytes(18).toString("base64url"), salin=x=>JSON.parse(JSON.stringify(x));
class Galat extends Error{constructor(kode,pesan){super(pesan);this.kode=kode}}
const tolak=(kode,pesan)=>{throw new Galat(kode,pesan)};
const acak=a=>{a=[...a];for(let i=a.length-1;i>0;i--){const j=crypto.randomInt(i+1);[a[i],a[j]]=[a[j],a[i]]}return a};

/* ---------- Isi game dan PIN ---------- */
const ringkas=p=>{const garam=crypto.randomBytes(16).toString("hex");return{garam,hash:crypto.scryptSync(p,garam,32).toString("hex")}};
const cocok=(p,s)=>crypto.timingSafeEqual(crypto.scryptSync(p,s.garam,32),Buffer.from(s.hash,"hex"));
fs.mkdirSync(DIR,{recursive:true});
let isi, kemasan;
if(fs.existsSync(BERKAS)) isi=JSON.parse(fs.readFileSync(BERKAS,"utf8"));
else{
  const pin=process.env.ADMIN_PIN||String(crypto.randomInt(1e7,1e8));
  isi={pin:ringkas(pin),video:salin(AWAL.video),soal:salin(AWAL.soal)}; simpan(isi);
  console.log(process.env.ADMIN_PIN?"PIN super admin diambil dari ADMIN_PIN.":`\n  PIN super admin: ${pin}\n  Catat sekarang, PIN ini hanya muncul sekali. Ganti di tab PIN.\n`);
}
function simpan(baru){fs.writeFileSync(BERKAS+".baru",JSON.stringify(baru));fs.renameSync(BERKAS+".baru",BERKAS);isi=baru;kemasan=null}
function kemas(){
  if(!kemasan){const t=JSON.stringify({peran:PERAN,video:isi.video,soal:isi.soal});kemasan={gz:zlib.gzipSync(t),t,etag:'"'+crypto.createHash("sha1").update(t).digest("hex")+'"'}}
  return kemasan;
}
const teks=(v,maks,nama)=>{v=typeof v==="string"?v.replace(/[\u0000-\u001f\u007f]+/g," ").trim():"";if(v.length>maks)tolak(400,`${nama} terlalu panjang.`);return v};
function periksaSoal(b){
  const s={nama:teks(b.nama,40,"Nama sampah"),w:b.w,tk:b.tk,peran:[..."psw"].filter(p=>String(b.peran||"").includes(p)).join(""),jelas:teks(b.jelas,200,"Penjelasan"),aksi:teks(b.aksi,200,"Langkah")};
  if(!s.nama||!s.jelas) tolak(400,"Isi nama sampah dan penjelasannya.");
  if(!["o","d","b","r"].includes(s.w)||![1,2,3].includes(s.tk)||!s.peran) tolak(400,"Lengkapi wadah, tingkat, dan pemain.");
  if(b.foto){if(typeof b.foto!=="string"||b.foto.length>250000||!/^data:image\/(png|webp|jpeg);base64,[\w+/=]+$/.test(b.foto))tolak(400,"Foto tidak bisa dipakai. Pilih foto lain.");s.foto=b.foto}
  else if(b.emoji) s.emoji=teks(b.emoji,16,"Emoji");
  if(typeof b.g==="string"&&/^[a-z]{1,20}$/.test(b.g)) s.g=b.g;
  return s;
}

/* ---------- Admin ---------- */
const sesi=new Map(), gagal=new Map();
const asal=q=>process.env.PROXY==="1"?String(q.headers["cf-connecting-ip"]||String(q.headers["x-forwarded-for"]||"").split(",").pop().trim()||q.socket.remoteAddress):q.socket.remoteAddress;
/* Batasi n kejadian per jangka waktu untuk satu kunci. */
function jatah(peta,k,n,ms){const kini=Date.now(),x=peta.get(k);if(!x||x.sampai<kini){peta.set(k,{n:1,sampai:kini+ms});return true}return ++x.n<=n}
const bawaToken=q=>(q.headers.authorization||"").replace(/^Bearer /,"");
const wajibAdmin=q=>{const t=sesi.get(bawaToken(q));if(!t||t<Date.now())tolak(401,"Sesi admin sudah habis. Masuk lagi.")};

/* ---------- Ruang: hanya di memori, hilang setelah selesai ---------- */
const ruang=new Map(), buatan=new Map();
const IKON=["🦌","🐱","🐰","🐼","🐯","🦁","🐘","🐵","🦆","🐦","🐢","🐟","🐝","🦋","🐸","🐔","🐳","🦊","🐨","🐙"];
const adaNama=(r,n)=>[...r.pemain.values()].some(p=>p.nama.toLowerCase()===n.toLowerCase());
function susun(p,l,n){
  const k=acak(l.w).map(w=>acak(isi.soal.filter(s=>s.w===w&&s.peran.includes(p)&&l.tk.includes(s.tk)))), h=[];
  while(h.length<n&&k.some(x=>x.length)) for(const x of k) if(x.length&&h.length<n) h.push(x.pop());
  return h;
}
function cariRuang(kode){const r=ruang.get(kode)||tolak(404,"Ruang tidak ditemukan atau sudah ditutup. Periksa lagi kodenya.");cekWaktu(r);return r}
/* Durasi kuis habis: ruang ditutup walau masih ada peserta yang belum selesai. */
const cekWaktu=r=>{if(r.status==="main"&&r.batas&&Date.now()>=r.batas)tutup(r)};
const sisaKuis=r=>r.status==="main"&&r.batas?Math.max(0,(r.batas-Date.now())/1000):null;
const wajibPemandu=(r,q)=>{if(bawaToken(q)!==r.token)tolak(403,"Hanya pembuat ruang yang bisa melakukan ini.")};
const pemainDari=(r,q)=>r.pemain.get(bawaToken(q))||tolak(403,"Kamu sudah tidak ada di ruang ini.");
const urutkan=r=>[...r.pemain.values()].sort((a,b)=>b.skor-a.skor||b.jawab.length-a.jawab.length||a.masuk-b.masuk);
const ringkasPemain=p=>({id:p.id,nama:p.nama,ikon:p.ikon,skor:p.skor,benar:p.jawab.filter(j=>j.betul).length,ke:p.jawab.length});
function tutup(r){if(r.status!=="selesai"){r.status="selesai";r.habis=Date.now()+JAM/2}}
/* Peserta yang menghilang lebih dari semenit tidak menahan peserta lain. */
function cekSelesai(r){if(r.status==="main"&&r.pemain.size){const a=[...r.pemain.values()],n=r.soal.length;if(a.some(p=>p.jawab.length>=n)&&a.every(p=>p.jawab.length>=n||Date.now()-p.dilihat>60000))tutup(r)}}
function keadaan(r,q){
  const t=bawaToken(q), dasar={kode:r.kode,status:r.status,peran:r.peran,judul:r.judul,n:r.soal.length,perSoal:r.perSoal,durasi:r.durasi,sisaKuis:sisaKuis(r),jumlah:r.pemain.size};
  if(t===r.token){
    cekSelesai(r); dasar.status=r.status;
    const h={...dasar,pemandu:true,pemain:urutkan(r).map(ringkasPemain)};
    if(r.status==="selesai"){const c=new Map();for(const p of r.pemain.values())for(const j of p.jawab){const x=c.get(j.s)||c.set(j.s,[0,0]).get(j.s);x[j.betul?0:1]++}
      h.sulit=[...c].filter(([,x])=>x[1]).sort((a,b)=>b[1][1]/(b[1][0]+b[1][1])-a[1][1]/(a[1][0]+a[1][1])||b[1][1]-a[1][1]).slice(0,6).map(([s,[b,x]])=>({soal:s,salah:x,dari:b+x}))}
    return h;
  }
  const p=r.pemain.get(t);
  if(p){p.dilihat=Date.now();cekSelesai(r);const u=urutkan(r);
    return{...dasar,status:r.status,aku:{...ringkasPemain(p),posisi:u.indexOf(p)+1},atas:u.slice(0,5).map(ringkasPemain),...(r.status==="selesai"?{salah:p.jawab.filter(j=>!j.betul).map(j=>j.s)}:{})}}
  return dasar;
}
setInterval(()=>{const k=Date.now();for(const [c,r] of ruang)if(r.habis<k)ruang.delete(c);for(const m of [gagal,buatan])for(const [a,x] of m)if(x.sampai<k)m.delete(a);for(const [t,x] of sesi)if(x<k)sesi.delete(t)},60000).unref();

const alamatLan=()=>{for(const a of Object.values(os.networkInterfaces()).flat())if(a.family==="IPv4"&&!a.internal&&/^(192\.168|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address))return`http://${a.address}:${PORT}`;return null};

/* ---------- API ---------- */
const API={
  "POST /admin/masuk"(q,b){
    const k=asal(q); if(!jatah(gagal,k,10,15*60e3)) tolak(429,"Terlalu banyak percobaan. Coba lagi 15 menit lagi.");
    if(typeof b.pin!=="string"||b.pin.length>100||!cocok(b.pin,isi.pin)) tolak(403,"PIN salah. Coba lagi.");
    gagal.delete(k); const t=token(); sesi.set(t,Date.now()+8*JAM); return{token:t};
  },
  "POST /admin/pin"(q,b){
    wajibAdmin(q); if(typeof b.lama!=="string"||!cocok(b.lama,isi.pin)) tolak(403,"PIN lama salah.");
    if(typeof b.baru!=="string"||b.baru.length<8||b.baru.length>100) tolak(400,"PIN baru minimal 8 angka atau huruf.");
    simpan({...isi,pin:ringkas(b.baru)}); const t=bawaToken(q); for(const s of sesi.keys())if(s!==t)sesi.delete(s); return{};
  },
  "POST /admin/soal"(q,b){
    wajibAdmin(q); const s=periksaSoal(b), a=[...isi.soal], i=b.id?a.findIndex(x=>x.id===b.id):-1;
    if(b.id&&i<0) tolak(404,"Soal ini sudah dihapus admin lain.");
    if(a.some((x,j)=>j!==i&&x.nama.toLowerCase()===s.nama.toLowerCase())) tolak(400,"Sampah dengan nama ini sudah ada.");
    if(i<0){if(a.length>=500)tolak(400,"Bank soal sudah penuh (500 soal).");a.unshift({id:"s"+token(),...s})}else a[i]={id:b.id,...s};
    simpan({...isi,soal:a}); return{};
  },
  "POST /admin/hapus"(q,b){wajibAdmin(q);simpan({...isi,soal:isi.soal.filter(s=>s.id!==b.id)});return{}},
  "POST /admin/video"(q,b){
    wajibAdmin(q); const v={judul:teks(b.judul,90,"Judul"),sumber:teks(b.sumber,500,"Link")};
    if(!v.judul||!v.sumber||(/^[^/?#]*:/.test(v.sumber)&&!/^https?:\/\//i.test(v.sumber))) tolak(400,"Isi judul dan link video yang benar."); simpan({...isi,video:v}); return{};
  },
  "POST /admin/pulihkan"(q){wajibAdmin(q);simpan({...isi,video:salin(AWAL.video),soal:salin(AWAL.soal)});return{}},
  "GET /admin/ruang"(q){wajibAdmin(q);const lan=alamatLan();return{ruang:[...ruang.values()].filter(r=>{cekWaktu(r);return r.status!=="selesai"}).map(r=>({kode:r.kode,token:r.token,lan,judul:r.judul,status:r.status,jumlah:r.pemain.size}))}},
  "POST /ruang"(q,b){
    wajibAdmin(q);
    const P=Object.hasOwn(PERAN,b.peran)&&PERAN[b.peran];
    /* Ruang memakai gabungan wadah dan tingkat dari semua level pemain itu. */
    const l=P&&{w:[..."odbr"].filter(w=>P.level.some(x=>x.w.includes(w))).join(""),tk:[...new Set(P.level.flatMap(x=>x.tk))]};
    if(!l||![5,10,15,20].includes(b.jumlah)||![0,10,20,30].includes(b.perSoal)||![0,3,5,10,15,20,30,45,60].includes(b.durasi)) tolak(400,"Pengaturan ruang belum lengkap.");
    if(ruang.size>=BATAS_RUANG||!jatah(buatan,asal(q),60,JAM)) tolak(429,"Terlalu banyak ruang dibuat. Coba lagi nanti.");
    const soal=susun(b.peran,l,b.jumlah); if(!soal.length) tolak(400,"Belum ada soal untuk level ini.");
    let kode; do kode=String(crypto.randomInt(1e5,1e6)); while(ruang.has(kode));
    const r={kode,token:token(),peran:b.peran,judul:P.nama,w:l.w,soal:salin(soal),perSoal:b.perSoal,durasi:b.durasi,batas:0,status:"lobi",pemain:new Map(),habis:Date.now()+4*JAM};
    ruang.set(kode,r); return{kode,token:r.token,lan:alamatLan()};
  },
  "GET /ruang/:"(q,b,k){return keadaan(cariRuang(k),q)},
  "POST /ruang/:/ikut"(q,b,k){
    const r=cariRuang(k); if(r.status==="selesai") tolak(409,"Permainan di ruang ini sudah selesai.");
    if(r.pemain.size>=BATAS_PEMAIN) tolak(409,"Ruang ini sudah penuh.");
    const nama=teks(b.nama,20,"Nama");
    if(!nama) tolak(400,"Isi nama panggilanmu dulu.");
    if(adaNama(r,nama)) tolak(409,"Nama ini sudah dipakai. Tambahkan huruf atau angka supaya berbeda.");
    const t=token(); r.pemain.set(t,{id:token(),nama,ikon:IKON[crypto.randomInt(IKON.length)],skor:0,jawab:[],urut:acak(r.soal),mulai:0,masuk:Date.now(),dilihat:Date.now()});
    return{token:t};
  },
  "POST /ruang/:/mulai"(q,b,k){const r=cariRuang(k);wajibPemandu(r,q);if(!r.pemain.size)tolak(400,"Belum ada peserta.");if(r.status==="lobi"){r.status="main";if(r.durasi)r.batas=Date.now()+r.durasi*60e3}return{}},
  "POST /ruang/:/akhiri"(q,b,k){const r=cariRuang(k);wajibPemandu(r,q);tutup(r);return{}},
  "POST /ruang/:/keluarkan"(q,b,k){const r=cariRuang(k);wajibPemandu(r,q);for(const [t,p] of r.pemain)if(p.id===b.id)r.pemain.delete(t);return{}},
  "POST /ruang/:/soal"(q,b,k){
    const r=cariRuang(k),p=pemainDari(r,q),ke=p.jawab.length; p.dilihat=Date.now();
    if(r.status!=="main"||ke>=r.soal.length) return{selesai:true};
    if(p.untuk!==ke){p.untuk=ke;p.mulai=Date.now()}
    const {nama,g,emoji,foto}=p.urut[ke];
    return{ke,n:r.soal.length,w:r.w,perSoal:r.perSoal,sisa:r.perSoal?Math.max(0,r.perSoal-(Date.now()-p.mulai)/1000):0,skor:p.skor,sisaKuis:sisaKuis(r),soal:{nama,g,emoji,foto}};
  },
  "POST /ruang/:/jawab"(q,b,k){
    const r=cariRuang(k),p=pemainDari(r,q); p.dilihat=Date.now();
    /* Kiriman ulang karena koneksi putus mendapat hasil yang sama, tidak dihitung dua kali. */
    if(p.jawab.length===b.ke+1&&p.akhir) return p.akhir;
    if(r.status!=="main") return{selesai:true};
    if(b.ke!==p.jawab.length||p.untuk!==b.ke) tolak(409,"Soal ini sudah lewat.");
    const s=p.urut[b.ke], lama=(Date.now()-p.mulai)/1000, telat=r.perSoal&&lama>r.perSoal+3, betul=b.w===s.w&&!telat;
    const poin=betul?(r.perSoal?600+Math.round(400*Math.max(0,1-lama/r.perSoal)):1000):0;
    p.skor+=poin; p.jawab.push({s:{id:s.id,nama:s.nama,w:s.w,jelas:s.jelas,g:s.g,emoji:s.emoji,foto:s.foto},betul}); cekSelesai(r);
    return p.akhir={betul,telat:!!telat||b.w===null,w:s.w,jelas:s.jelas,aksi:s.aksi,poin,skor:p.skor};
  }
};
const baca=q=>new Promise((ok,no)=>{let n=0;const a=[];q.on("data",d=>{n+=d.length;if(n>400000){no(new Galat(413,"Data terlalu besar."));q.pause()}else a.push(d)});q.on("end",()=>{try{const x=a.length?JSON.parse(Buffer.concat(a)):{};ok(x&&typeof x==="object"&&!Array.isArray(x)?x:{})}catch{no(new Galat(400,"Data tidak terbaca."))}});q.on("error",no)});
const JENIS={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".mp4":"video/mp4",".m4v":"video/mp4",".webm":"video/webm",".ogv":"video/ogg"};
function statis(q,s,u){
  let f; try{f=path.normalize(path.join(PUBLIK,u==="/"?"index.html":decodeURIComponent(u)))}catch{f=""}
  const tipe=JENIS[path.extname(f).toLowerCase()]; let st;
  if(tipe&&f.startsWith(PUBLIK+path.sep)) try{st=fs.statSync(f)}catch{}
  if(!st?.isFile()){s.writeHead(404,{"content-type":"text/plain; charset=utf-8"});return s.end("Halaman tidak ditemukan")}
  const etag=`"${st.size}-${st.mtimeMs}"`, h={"content-type":tipe,etag,"cache-control":"no-cache","accept-ranges":"bytes"};
  if(q.headers["if-none-match"]===etag){s.writeHead(304,h);return s.end()}
  const m=/^bytes=(\d*)-(\d*)$/.exec(q.headers.range||""); let a=0,z=st.size-1,kode=200;
  if(m&&(m[1]||m[2])){if(m[1]){a=+m[1];if(m[2])z=Math.min(z,+m[2])}else a=Math.max(0,st.size-m[2]);if(a>z){s.writeHead(416,{"content-range":`bytes */${st.size}`});return s.end()}kode=206;h["content-range"]=`bytes ${a}-${z}/${st.size}`}
  h["content-length"]=z-a+1; s.writeHead(kode,h); if(q.method==="HEAD")return s.end();
  pipeline(fs.createReadStream(f,{start:a,end:z}),s,()=>{});
}
http.createServer(async(q,s)=>{
  const u=q.url.split("?")[0];
  s.setHeader("x-content-type-options","nosniff"); s.setHeader("x-frame-options","SAMEORIGIN"); s.setHeader("referrer-policy","strict-origin-when-cross-origin");
  s.setHeader("content-security-policy","default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data: blob:; font-src data:; media-src 'self' https: http:; frame-src https://www.youtube-nocookie.com; object-src 'none'; base-uri 'none'");
  if(!u.startsWith("/api/")){if(!["GET","HEAD"].includes(q.method)){s.writeHead(405);return s.end()}return statis(q,s,u)}
  try{
    if(u==="/api/isi"&&q.method==="GET"){const k=kemas(),h={"content-type":"application/json; charset=utf-8",etag:k.etag,"cache-control":"no-cache",vary:"accept-encoding"};
      if(q.headers["if-none-match"]===k.etag){s.writeHead(304,h);return s.end()}
      const z=/\bgzip\b/.test(q.headers["accept-encoding"]||"");if(z)h["content-encoding"]="gzip";s.writeHead(200,h);return s.end(z?k.gz:k.t)}
    const m=/^\/ruang\/(\d{6})(\/\w+)?$/.exec(u.slice(4)), f=API[`${q.method} ${m?"/ruang/:"+(m[2]||""):u.slice(4)}`]||tolak(404,"Alamat tidak dikenal.");
    const h=JSON.stringify(f(q,q.method==="POST"?await baca(q):{},m?.[1]));
    s.writeHead(200,{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}); s.end(h);
  }catch(e){
    if(!(e instanceof Galat)) console.error(e);
    if(!s.headersSent) s.writeHead(e.kode>=400&&e.kode<600?e.kode:500,{"content-type":"application/json; charset=utf-8","cache-control":"no-store",...(e.kode===413?{connection:"close"}:{})});
    s.end(JSON.stringify({galat:e instanceof Galat?e.message:"Server bermasalah. Coba lagi."}));
  }
}).listen(PORT,()=>console.log(`Pilah Sampah berjalan.\n  Di komputer ini : http://localhost:${PORT}\n  Dari HP satu Wi-Fi: ${alamatLan()||"(jaringan tidak ditemukan)"}`));
