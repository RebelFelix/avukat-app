import { useState, useEffect, useRef } from "react";

const KAT = {
  icra:      { label:"İcra",      color:"#F59E0B", bg:"#FEF3C7" },
  ceza:      { label:"Ceza",      color:"#EF4444", bg:"#FEE2E2" },
  hukuk:     { label:"Hukuk",     color:"#3B82F6", bg:"#DBEAFE" },
  dava_disi: { label:"Dava Dışı", color:"#8B5CF6", bg:"#EDE9FE" },
};

const TABS = [
  { id:"tumu",      label:"Tümü"      },
  { id:"icra",      label:"İcra"      },
  { id:"ceza",      label:"Ceza"      },
  { id:"hukuk",     label:"Hukuk"     },
  { id:"dava_disi", label:"Dava Dışı" },
];

const TOOLS = [
  {
    name: "dosya_ekle",
    description: "Yeni bir hukuki dosya/dava oluşturur.",
    input_schema: {
      type: "object",
      properties: {
        baslik:   { type:"string"  },
        kategori: { type:"string", enum:["icra","ceza","hukuk","dava_disi"] },
        dosyaNo:  { type:"string"  },
        taraflar: { type:"string"  },
        mahkeme:  { type:"string"  },
        durum:    { type:"string", enum:["aktif","beklemede","kapali"] },
        notlar:   { type:"string"  },
      },
      required: ["baslik","kategori"],
    },
  },
  {
    name: "dosya_guncelle",
    description: "Mevcut bir dosyayı günceller. dosya_id zorunludur.",
    input_schema: {
      type: "object",
      properties: {
        dosya_id: { type:"number" },
        baslik:   { type:"string" },
        kategori: { type:"string", enum:["icra","ceza","hukuk","dava_disi"] },
        dosyaNo:  { type:"string" },
        taraflar: { type:"string" },
        mahkeme:  { type:"string" },
        durum:    { type:"string", enum:["aktif","beklemede","kapali"] },
        notlar:   { type:"string" },
      },
      required: ["dosya_id"],
    },
  },
  {
    name: "termin_ekle",
    description: "Bir dosyaya termin ekler.",
    input_schema: {
      type: "object",
      properties: {
        dosya_id: { type:"number" },
        baslik:   { type:"string" },
        tarih:    { type:"string", description:"YYYY-MM-DD" },
        tur:      { type:"string", enum:["durusma","dilekce","diger"] },
      },
      required: ["dosya_id","baslik","tarih","tur"],
    },
  },
  {
    name: "termin_sil",
    description: "Dosyadan bir termini siler.",
    input_schema: {
      type: "object",
      properties: {
        dosya_id:  { type:"number" },
        termin_id: { type:"number" },
      },
      required: ["dosya_id","termin_id"],
    },
  },
];

const gunFarki    = t => { if (!t) return null; const b=new Date(); b.setHours(0,0,0,0); const d=new Date(t); d.setHours(0,0,0,0); return Math.round((d-b)/86400000); };
const formatTarih = t => t ? new Date(t).toLocaleDateString("tr-TR",{day:"numeric",month:"short",year:"numeric"}) : "";
const saat        = ()  => new Date().toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit"});
const yaklaşan    = d   => d.terminler?.length ? [...d.terminler].filter(t=>gunFarki(t.tarih)>=0).sort((a,b)=>new Date(a.tarih)-new Date(b.tarih))[0]||null : null;

const urgencyBadge = gun => {
  if (gun===null) return null;
  if (gun<0)   return {text:"Geçti",   color:"#EF4444",bg:"#FEE2E2"};
  if (gun===0) return {text:"Bugün!",  color:"#DC2626",bg:"#FEE2E2"};
  if (gun<=3)  return {text:`${gun}g`, color:"#D97706",bg:"#FEF3C7"};
  if (gun<=7)  return {text:`${gun}g`, color:"#3B82F6",bg:"#DBEAFE"};
  return             {text:`${gun}g`, color:"#6B7280",bg:"#F3F4F6"};
};

async function fileToBase64(file) {
  return new Promise((res,rej) => {
    const r = new FileReader();
    r.onload  = () => res(r.result.split(",")[1]);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

const BOSLUK = { baslik:"", kategori:"hukuk", dosyaNo:"", taraflar:"", mahkeme:"", durum:"aktif", notlar:"", terminler:[] };

export default function AvukatApp() {
  const [dosyalar,     setDosyalar]     = useState([]);
  const [aktifKat,     setAktifKat]     = useState("tumu");
  const [view,         setView]         = useState("liste");
  const [secili,       setSecili]       = useState(null);
  const [detayPanel,   setDetayPanel]   = useState("bilgi");
  const [form,         setForm]         = useState({...BOSLUK});
  const [duzenle,      setDuzenle]      = useState(false);
  const [terminForm,   setTerminForm]   = useState({baslik:"",tarih:"",tur:"durusma"});
  const [terminAcik,   setTerminAcik]   = useState(false);
  const [aiAcik,       setAiAcik]       = useState(false);
  const [chatGorunum,  setChatGorunum]  = useState([]);
  const [chatHistory,  setChatHistory]  = useState([]);
  const [aiInput,      setAiInput]      = useState("");
  const [aiYukleniyor, setAiYukleniyor] = useState(false);
  const [dinleniyor,   setDinleniyor]   = useState(false);
  const [bekleyenDosya,setBekleyenDosya]= useState(null);
  const [appYukleniyor,setAppYukleniyor]= useState(true);

  const dosyalarRef    = useRef(dosyalar);
  const recognitionRef = useRef(null);
  const chatSonRef     = useRef(null);
  const fileInputRef   = useRef(null);

  useEffect(() => { dosyalarRef.current = dosyalar; }, [dosyalar]);
  useEffect(() => { yukle(); }, []);
  useEffect(() => { chatSonRef.current?.scrollIntoView({behavior:"smooth"}); }, [chatGorunum.length, aiYukleniyor]);

  // ── Storage (localStorage) ───────────────────────────────────────────────
  function yukle() {
    try {
      const d = localStorage.getItem("avukat_dosyalar");
      if (d) setDosyalar(JSON.parse(d));
      const c = localStorage.getItem("avukat_chat");
      if (c) { const s=JSON.parse(c); setChatGorunum(s.gorunum||[]); setChatHistory(s.history||[]); }
    } catch(_) {}
    setAppYukleniyor(false);
  }

  function dosyaKaydet(yeni) {
    setDosyalar(yeni);
    dosyalarRef.current = yeni;
    if (secili) { const g=yeni.find(d=>d.id===secili.id); if(g) setSecili(g); }
    try { localStorage.setItem("avukat_dosyalar", JSON.stringify(yeni)); } catch(_) {}
  }

  function chatKaydet(gorunum, history) {
    setChatGorunum(gorunum);
    setChatHistory(history);
    try { localStorage.setItem("avukat_chat", JSON.stringify({gorunum:gorunum.slice(-60), history:history.slice(-40)})); } catch(_) {}
  }

  // ── Dosya İşlemleri ──────────────────────────────────────────────────────
  const dosyaAc = d => { setSecili(d); setDetayPanel("bilgi"); setView("detay"); };
  const formAc  = (d=null) => { setForm(d?{...d}:{...BOSLUK,terminler:[]}); setDuzenle(!!d); setView("form"); };

  function formKaydet() {
    if (!form.baslik.trim()) return;
    let yeni;
    if (duzenle) {
      yeni = dosyalar.map(d => d.id===form.id ? {...form} : d);
      setSecili({...form}); setView("detay");
    } else {
      const d = {...form, id:Date.now(), olusturma:new Date().toISOString()};
      yeni = [d,...dosyalar]; setSecili(d); setView("detay");
    }
    dosyaKaydet(yeni);
  }

  function dosyaSil(id) {
    if (!confirm("Bu dosyayı silmek istediğine emin misin?")) return;
    dosyaKaydet(dosyalar.filter(d=>d.id!==id));
    setView("liste");
  }

  function terminEkle() {
    if (!terminForm.baslik||!terminForm.tarih) return;
    const t={id:Date.now(),...terminForm};
    const yeni=dosyalar.map(d=>d.id===secili.id?{...d,terminler:[...(d.terminler||[]),t]}:d);
    dosyaKaydet(yeni); setTerminForm({baslik:"",tarih:"",tur:"durusma"}); setTerminAcik(false);
  }

  function terminSil(tid) {
    dosyaKaydet(dosyalar.map(d=>d.id===secili.id?{...d,terminler:d.terminler.filter(t=>t.id!==tid)}:d));
  }

  // ── Tool Execution ────────────────────────────────────────────────────────
  function executeTool(name, input, curDosyalar) {
    let sonDosyalar=[...curDosyalar], resultMsg="", actionCard=null;
    switch (name) {
      case "dosya_ekle": {
        const yeni={id:Date.now(),baslik:input.baslik,kategori:input.kategori||"hukuk",dosyaNo:input.dosyaNo||"",taraflar:input.taraflar||"",mahkeme:input.mahkeme||"",durum:input.durum||"aktif",notlar:input.notlar||"",terminler:[],olusturma:new Date().toISOString()};
        sonDosyalar=[yeni,...curDosyalar];
        resultMsg=JSON.stringify({success:true,dosya_id:yeni.id});
        actionCard={type:"action",icon:"✅",title:`Oluşturuldu: ${yeni.baslik}`,sub:KAT[yeni.kategori]?.label,tarih:saat()};
        break;
      }
      case "dosya_guncelle": {
        const {dosya_id,...updates}=input;
        sonDosyalar=curDosyalar.map(d=>d.id===dosya_id?{...d,...updates}:d);
        const h=sonDosyalar.find(d=>d.id===dosya_id);
        resultMsg=JSON.stringify({success:true});
        actionCard={type:"action",icon:"✏️",title:`Güncellendi: ${h?.baslik||"Dosya"}`,sub:Object.keys(updates).join(", "),tarih:saat()};
        break;
      }
      case "termin_ekle": {
        const {dosya_id,...td}=input;
        const yt={id:Date.now(),...td};
        sonDosyalar=curDosyalar.map(d=>d.id===dosya_id?{...d,terminler:[...(d.terminler||[]),yt]}:d);
        const h=sonDosyalar.find(d=>d.id===dosya_id);
        resultMsg=JSON.stringify({success:true,termin_id:yt.id});
        actionCard={type:"action",icon:"📅",title:`Termin: ${td.baslik}`,sub:`${h?.baslik||""} · ${formatTarih(td.tarih)}`,tarih:saat()};
        break;
      }
      case "termin_sil": {
        sonDosyalar=curDosyalar.map(d=>d.id===input.dosya_id?{...d,terminler:d.terminler.filter(t=>t.id!==input.termin_id)}:d);
        resultMsg=JSON.stringify({success:true});
        actionCard={type:"action",icon:"🗑️",title:"Termin silindi",sub:"",tarih:saat()};
        break;
      }
      default: resultMsg=JSON.stringify({success:false});
    }
    return {sonDosyalar,resultMsg,actionCard};
  }

  // ── AI Gönder ─────────────────────────────────────────────────────────────
  async function aiGonder(mesaj, dosya=null) {
    if (!mesaj?.trim()&&!dosya) return;
    if (aiYukleniyor) return;
    setAiInput(""); setBekleyenDosya(null); setAiYukleniyor(true);

    const userItem={type:"user",text:mesaj||"(dosya gönderildi)",dosyaAdi:dosya?.name||null,tarih:saat()};
    let gorunum=[...chatGorunum,userItem];
    setChatGorunum(gorunum);

    const userContent=[];
    if (dosya) {
      try {
        const b64=await fileToBase64(dosya);
        if (dosya.type==="application/pdf") userContent.push({type:"document",source:{type:"base64",media_type:"application/pdf",data:b64}});
        else if (dosya.type.startsWith("image/")) userContent.push({type:"image",source:{type:"base64",media_type:dosya.type,data:b64}});
      } catch(e) { console.error(e); }
    }
    if (mesaj?.trim()) userContent.push({type:"text",text:mesaj});

    const apiUserMsg=userContent.length===1&&!dosya?mesaj:userContent;
    let history=[...chatHistory,{role:"user",content:apiUserMsg}];

    const bugun=new Date().toLocaleDateString("tr-TR",{day:"numeric",month:"long",year:"numeric"});
    const curDosyalar=dosyalarRef.current;
    const sistem=`Sen bir avukatın kişisel asistanısın. Türkçe, kısa ve net konuş.
Bugün: ${bugun}

Mevcut dosyalar:
${curDosyalar.length===0?"Henüz dosya yok.":curDosyalar.map(d=>`• ID:${d.id} [${KAT[d.kategori]?.label}] "${d.baslik}" | ${d.taraflar||"—"} | ${d.mahkeme||"—"} | Terminler: ${d.terminler?.map(t=>`${t.baslik}(${formatTarih(t.tarih)},id:${t.id})`).join(", ")||"yok"}`).join("\n")}

Görsel/belge gönderilirse içeriği analiz et ve uygun araçlarla dosyaları güncelle ya da oluştur.`;

    try {
      let loopDosyalar=[...curDosyalar], loopHistory=[...history], loopGorunum=[...gorunum];
      for (let i=0;i<6;i++) {
        // API call goes through our serverless function — key stays secure on server
        const res=await fetch("/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({model:"claude-sonnet-4-6",max_tokens:1000,system:sistem,tools:TOOLS,messages:loopHistory})});
        const data=await res.json();
        const content=data.content||[];
        loopHistory=[...loopHistory,{role:"assistant",content}];
        const toolBlocks=content.filter(b=>b.type==="tool_use");
        const textBlocks=content.filter(b=>b.type==="text");
        if (toolBlocks.length===0) {
          if (textBlocks.length>0) { const ai={type:"assistant",text:textBlocks.map(b=>b.text).join("\n"),tarih:saat()}; loopGorunum=[...loopGorunum,ai]; setChatGorunum(loopGorunum); }
          break;
        }
        const toolResults=[];
        for (const block of toolBlocks) {
          const {sonDosyalar,resultMsg,actionCard}=executeTool(block.name,block.input,loopDosyalar);
          loopDosyalar=sonDosyalar;
          toolResults.push({type:"tool_result",tool_use_id:block.id,content:resultMsg});
          if (actionCard) { loopGorunum=[...loopGorunum,actionCard]; setChatGorunum([...loopGorunum]); }
        }
        if (textBlocks.length>0) { const ai={type:"assistant",text:textBlocks.map(b=>b.text).join("\n"),tarih:saat()}; loopGorunum=[...loopGorunum,ai]; setChatGorunum([...loopGorunum]); }
        dosyaKaydet(loopDosyalar);
        loopHistory=[...loopHistory,{role:"user",content:toolResults}];
      }
      chatKaydet(loopGorunum,loopHistory);
    } catch(e) {
      console.error(e);
      const err={type:"assistant",text:"Bağlantı hatası, tekrar dene.",tarih:saat()};
      const g=[...gorunum,err]; setChatGorunum(g); chatKaydet(g,history);
    }
    setAiYukleniyor(false);
  }

  function sesBaslat() {
    const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
    if (!SR) { alert("Ses için Chrome veya Safari kullan."); return; }
    if (dinleniyor) { recognitionRef.current?.stop(); return; }
    const r=new SR(); r.lang="tr-TR"; r.continuous=false; r.interimResults=false;
    r.onstart=()=>setDinleniyor(true); r.onend=()=>setDinleniyor(false);
    r.onresult=e=>{const txt=e.results[0][0].transcript;setAiInput(txt);setTimeout(()=>aiGonder(txt),300);};
    r.onerror=()=>setDinleniyor(false);
    recognitionRef.current=r; r.start();
  }

  const filtrelenmis=aktifKat==="tumu"?dosyalar:dosyalar.filter(d=>d.kategori===aktifKat);
  const sirali=[...filtrelenmis].sort((a,b)=>{const at=yaklaşan(a),bt=yaklaşan(b);if(!at&&!bt)return 0;if(!at)return 1;if(!bt)return -1;return new Date(at.tarih)-new Date(bt.tarih);});
  const acilSayisi=dosyalar.filter(d=>{const t=yaklaşan(d);return t&&gunFarki(t.tarih)>=0&&gunFarki(t.tarih)<=7;}).length;

  // ── AI Panel ─────────────────────────────────────────────────────────────
  const AIPanel=()=>(
    <div style={{position:"fixed",inset:0,background:"#0F172A",zIndex:200,display:"flex",flexDirection:"column",fontFamily:"'Segoe UI',system-ui,sans-serif"}}>
      <div style={{padding:"16px 16px 12px",borderBottom:"1px solid #1E293B",display:"flex",alignItems:"center",justifyContent:"space-between",flexShrink:0}}>
        <div>
          <h2 style={{color:"#F8FAFC",fontSize:18,fontWeight:800,margin:0}}>🤖 AI Asistan</h2>
          <p style={{color:"#475569",fontSize:12,margin:"2px 0 0"}}>Sesli talimat · Görsel/PDF analiz · Dosya yönetimi</p>
        </div>
        <div style={{display:"flex",gap:8}}>
          {chatGorunum.length>0&&<button onClick={()=>chatKaydet([],[])} style={{background:"#1E293B",border:"none",color:"#64748B",borderRadius:8,padding:"6px 10px",cursor:"pointer",fontSize:12}}>Temizle</button>}
          <button onClick={()=>setAiAcik(false)} style={{background:"#1E293B",border:"none",color:"#94A3B8",borderRadius:8,padding:"6px 12px",cursor:"pointer",fontSize:14,fontWeight:700}}>✕</button>
        </div>
      </div>

      <div style={{flex:1,overflowY:"auto",padding:"16px",display:"flex",flexDirection:"column",gap:10}}>
        {chatGorunum.length===0&&(
          <div style={{textAlign:"center",padding:"40px 20px",color:"#334155"}}>
            <p style={{fontSize:36,margin:"0 0 12px"}}>🤖</p>
            <p style={{fontWeight:700,fontSize:16,color:"#64748B",margin:"0 0 12px"}}>Ne yapmamı istersin?</p>
            {['"Yılmaz aleyhine icra dosyası aç"','"Ahmet Davası\'na 15 Temmuz duruşma ekle"','"Tüm aktif dosyaları listele"'].map((ex,i)=>(
              <p key={i} onClick={()=>setAiInput(ex.replace(/"/g,""))} style={{fontSize:13,color:"#3B82F6",cursor:"pointer",margin:"4px 0",padding:"6px 12px",background:"#1E293B",borderRadius:8,display:"inline-block"}}>{ex}</p>
            ))}
            <p style={{color:"#475569",fontSize:12,marginTop:16}}>veya görsel / PDF yükle 📎</p>
          </div>
        )}
        {chatGorunum.map((item,i)=>{
          if (item.type==="user") return (
            <div key={i} style={{display:"flex",justifyContent:"flex-end"}}>
              <div style={{maxWidth:"80%",background:"#1E3A5F",borderRadius:"14px 14px 4px 14px",padding:"10px 13px"}}>
                {item.dosyaAdi&&<p style={{margin:"0 0 4px",fontSize:11,color:"#7DD3FC",fontWeight:600}}>📎 {item.dosyaAdi}</p>}
                <p style={{margin:0,color:"#F0F9FF",fontSize:13,lineHeight:1.5,whiteSpace:"pre-wrap"}}>{item.text}</p>
                <p style={{margin:"4px 0 0",fontSize:10,color:"#475569",textAlign:"right"}}>{item.tarih}</p>
              </div>
            </div>
          );
          if (item.type==="assistant") return (
            <div key={i} style={{display:"flex",justifyContent:"flex-start"}}>
              <div style={{maxWidth:"85%",background:"#1E293B",borderRadius:"14px 14px 14px 4px",padding:"10px 13px"}}>
                <p style={{margin:0,color:"#E2E8F0",fontSize:13,lineHeight:1.6,whiteSpace:"pre-wrap"}}>{item.text}</p>
                <p style={{margin:"4px 0 0",fontSize:10,color:"#475569"}}>{item.tarih}</p>
              </div>
            </div>
          );
          if (item.type==="action") return (
            <div key={i} style={{display:"flex",justifyContent:"center"}}>
              <div style={{background:"#0D2137",border:"1px solid #1E3A5F",borderRadius:12,padding:"10px 16px",maxWidth:"90%",textAlign:"center"}}>
                <p style={{margin:0,fontSize:14}}>{item.icon} <span style={{color:"#7DD3FC",fontWeight:700,fontSize:13}}>{item.title}</span></p>
                {item.sub&&<p style={{margin:"3px 0 0",color:"#475569",fontSize:11}}>{item.sub}</p>}
              </div>
            </div>
          );
          return null;
        })}
        {aiYukleniyor&&(
          <div style={{display:"flex",justifyContent:"flex-start"}}>
            <div style={{background:"#1E293B",borderRadius:"14px 14px 14px 4px",padding:"12px 16px"}}>
              <span style={{color:"#475569",fontSize:16,letterSpacing:3}}>● ● ●</span>
            </div>
          </div>
        )}
        <div ref={chatSonRef}/>
      </div>

      {bekleyenDosya&&(
        <div style={{padding:"8px 16px",background:"#0D1829",borderTop:"1px solid #1E293B",display:"flex",alignItems:"center",gap:8}}>
          <span style={{fontSize:16}}>{bekleyenDosya.type==="application/pdf"?"📄":"🖼️"}</span>
          <span style={{color:"#7DD3FC",fontSize:12,flex:1}}>{bekleyenDosya.name}</span>
          <button onClick={()=>setBekleyenDosya(null)} style={{background:"none",border:"none",color:"#475569",cursor:"pointer",fontSize:16}}>×</button>
        </div>
      )}

      <div style={{padding:"12px 16px 20px",borderTop:"1px solid #1E293B",display:"flex",gap:8,alignItems:"center",flexShrink:0}}>
        <input type="file" accept="image/*,.pdf" ref={fileInputRef} style={{display:"none"}} onChange={e=>{if(e.target.files[0])setBekleyenDosya(e.target.files[0]);e.target.value="";}}/>
        <button onClick={()=>fileInputRef.current?.click()} style={{width:44,height:44,borderRadius:12,border:"none",background:"#1E293B",color:bekleyenDosya?"#7DD3FC":"#475569",fontSize:18,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>📎</button>
        <input value={aiInput} onChange={e=>setAiInput(e.target.value)} onKeyDown={e=>e.key==="Enter"&&!e.shiftKey&&aiGonder(aiInput,bekleyenDosya)} placeholder={dinleniyor?"Dinleniyor...":"Talimat ver..."} style={{flex:1,padding:"11px 14px",borderRadius:12,border:"1.5px solid #1E293B",fontSize:14,outline:"none",background:"#1E293B",color:"#F1F5F9",boxSizing:"border-box"}}/>
        <button onClick={sesBaslat} style={{width:44,height:44,borderRadius:12,border:"none",cursor:"pointer",fontSize:18,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,background:dinleniyor?"#EF4444":"#1E293B",boxShadow:dinleniyor?"0 0 0 3px #7F1D1D":"none"}}>{dinleniyor?"⏹":"🎤"}</button>
        <button onClick={()=>aiGonder(aiInput,bekleyenDosya)} disabled={(!aiInput.trim()&&!bekleyenDosya)||aiYukleniyor} style={{width:44,height:44,borderRadius:12,border:"none",fontSize:18,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,cursor:(aiInput.trim()||bekleyenDosya)&&!aiYukleniyor?"pointer":"default",background:(aiInput.trim()||bekleyenDosya)&&!aiYukleniyor?"#3B82F6":"#1E293B",color:(aiInput.trim()||bekleyenDosya)&&!aiYukleniyor?"#fff":"#334155"}}>↑</button>
      </div>
    </div>
  );

  if (appYukleniyor) return <div style={{minHeight:"100vh",background:"#0F172A",display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"'Segoe UI',system-ui,sans-serif"}}><p style={{color:"#334155"}}>Yükleniyor...</p></div>;

  // ── LİSTE ────────────────────────────────────────────────────────────────
  if (view==="liste") return (
    <div style={{minHeight:"100vh",background:"#F1F5F9",fontFamily:"'Segoe UI',system-ui,sans-serif"}}>
      {aiAcik&&<AIPanel/>}
      <div style={{background:"#0F172A",padding:"20px 16px 0",position:"sticky",top:0,zIndex:10}}>
        <div style={{maxWidth:540,margin:"0 auto"}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:14}}>
            <div>
              <p style={{color:"#334155",fontSize:11,letterSpacing:1.5,textTransform:"uppercase",margin:0}}>Dosya Yönetimi</p>
              <h1 style={{color:"#F8FAFC",fontSize:24,fontWeight:800,margin:"2px 0 0"}}>Dosyalarım</h1>
            </div>
            <div style={{display:"flex",gap:8,alignItems:"center",marginTop:4}}>
              {acilSayisi>0&&<div style={{background:"#EF4444",borderRadius:20,padding:"4px 10px"}}><span style={{color:"#fff",fontSize:12,fontWeight:700}}>⚡{acilSayisi}</span></div>}
              <button onClick={()=>setAiAcik(true)} style={{background:"#3B82F6",border:"none",borderRadius:20,padding:"6px 14px",cursor:"pointer",color:"#fff",fontSize:12,fontWeight:700}}>🤖 AI</button>
            </div>
          </div>
          <div style={{display:"flex",gap:6,overflowX:"auto",paddingBottom:2}}>
            {TABS.map(t=>(
              <button key={t.id} onClick={()=>setAktifKat(t.id)} style={{padding:"7px 13px",borderRadius:20,border:"none",whiteSpace:"nowrap",cursor:"pointer",fontSize:12,fontWeight:aktifKat===t.id?700:500,background:aktifKat===t.id?"#F8FAFC":"#1E293B",color:aktifKat===t.id?"#0F172A":"#64748B"}}>
                {t.label}{t.id!=="tumu"&&<span style={{marginLeft:4,opacity:0.6}}>{dosyalar.filter(d=>d.kategori===t.id).length}</span>}
              </button>
            ))}
          </div>
          <div style={{height:12}}/>
        </div>
      </div>
      <div style={{maxWidth:540,margin:"0 auto",padding:"14px 16px 88px"}}>
        {sirali.length===0?(
          <div style={{textAlign:"center",padding:56,color:"#94A3B8"}}>
            <p style={{fontSize:36,margin:"0 0 8px"}}>📂</p>
            <p style={{margin:0,fontWeight:600,color:"#64748B"}}>Henüz dosya yok</p>
            <p style={{margin:"4px 0 0",fontSize:13}}>+ veya AI ile ekle</p>
          </div>
        ):(
          <div style={{display:"flex",flexDirection:"column",gap:10}}>
            {sirali.map(d=>{
              const k=KAT[d.kategori],yt=yaklaşan(d),gun=yt?gunFarki(yt.tarih):null,badge=urgencyBadge(gun);
              return (
                <div key={d.id} onClick={()=>dosyaAc(d)} style={{background:"#fff",borderRadius:14,padding:"14px 16px",cursor:"pointer",borderLeft:`4px solid ${k?.color||"#94A3B8"}`,boxShadow:"0 1px 4px rgba(0,0,0,0.06)"}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
                    <div style={{flex:1,minWidth:0}}>
                      <div style={{display:"flex",gap:6,marginBottom:5}}>
                        <span style={{background:k?.bg,color:k?.color,fontSize:10,fontWeight:700,padding:"2px 8px",borderRadius:10}}>{k?.label}</span>
                        <span style={{background:d.durum==="aktif"?"#DCFCE7":d.durum==="beklemede"?"#FEF9C3":"#F3F4F6",color:d.durum==="aktif"?"#16A34A":d.durum==="beklemede"?"#CA8A04":"#6B7280",fontSize:10,fontWeight:600,padding:"2px 8px",borderRadius:10}}>
                          {d.durum==="aktif"?"Aktif":d.durum==="beklemede"?"Beklemede":"Kapalı"}
                        </span>
                      </div>
                      <p style={{margin:0,fontWeight:700,color:"#0F172A",fontSize:15,lineHeight:1.3}}>{d.baslik}</p>
                      {d.taraflar&&<p style={{margin:"3px 0 0",fontSize:12,color:"#64748B"}}>{d.taraflar}</p>}
                      {yt&&(
                        <div style={{display:"flex",alignItems:"center",gap:6,marginTop:8}}>
                          <span style={{fontSize:11}}>{yt.tur==="durusma"?"⚖️":yt.tur==="dilekce"?"📄":"📌"}</span>
                          <span style={{fontSize:12,color:"#64748B"}}>{yt.baslik} · {formatTarih(yt.tarih)}</span>
                          {badge&&<span style={{background:badge.bg,color:badge.color,fontSize:10,fontWeight:700,padding:"1px 6px",borderRadius:8}}>{badge.text}</span>}
                        </div>
                      )}
                    </div>
                    <span style={{color:"#CBD5E1",fontSize:20,marginLeft:8}}>›</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <button onClick={()=>formAc()} style={{position:"fixed",bottom:24,right:24,width:54,height:54,borderRadius:27,background:"#0F172A",color:"#fff",border:"none",fontSize:26,cursor:"pointer",boxShadow:"0 4px 16px rgba(0,0,0,0.25)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:100}}>+</button>
    </div>
  );

  // ── DETAY ────────────────────────────────────────────────────────────────
  if (view==="detay"&&secili) {
    const k=KAT[secili.kategori];
    const terminlerSirali=[...(secili.terminler||[])].sort((a,b)=>new Date(a.tarih)-new Date(b.tarih));
    return (
      <div style={{minHeight:"100vh",background:"#F1F5F9",fontFamily:"'Segoe UI',system-ui,sans-serif"}}>
        {aiAcik&&<AIPanel/>}
        <div style={{background:"#0F172A",padding:"16px 16px 0",position:"sticky",top:0,zIndex:10}}>
          <div style={{maxWidth:540,margin:"0 auto"}}>
            <div style={{display:"flex",alignItems:"flex-start",gap:10,marginBottom:14}}>
              <button onClick={()=>setView("liste")} style={{background:"none",border:"none",color:"#64748B",fontSize:22,cursor:"pointer",padding:"0 2px",lineHeight:1,marginTop:3}}>‹</button>
              <div style={{flex:1,minWidth:0}}>
                <span style={{background:k?.bg,color:k?.color,fontSize:10,fontWeight:700,padding:"2px 8px",borderRadius:10}}>{k?.label}</span>
                <p style={{color:"#F8FAFC",fontWeight:700,fontSize:16,margin:"4px 0 0",lineHeight:1.2}}>{secili.baslik}</p>
                {secili.dosyaNo&&<p style={{color:"#475569",fontSize:12,margin:"2px 0 0"}}>{secili.dosyaNo}</p>}
              </div>
              <div style={{display:"flex",gap:8,marginTop:2}}>
                <button onClick={()=>setAiAcik(true)} style={{background:"#3B82F6",border:"none",color:"#fff",borderRadius:8,padding:"7px 10px",cursor:"pointer",fontSize:12,fontWeight:700}}>🤖</button>
                <button onClick={()=>formAc(secili)} style={{background:"#1E293B",border:"none",color:"#94A3B8",borderRadius:8,padding:"7px 12px",cursor:"pointer",fontSize:12,fontWeight:600}}>Düzenle</button>
              </div>
            </div>
            <div style={{display:"flex"}}>
              {[{id:"bilgi",label:"Bilgi"},{id:"terminler",label:`Takvim${secili.terminler?.length?` (${secili.terminler.length})`:""}`}].map(p=>(
                <button key={p.id} onClick={()=>setDetayPanel(p.id)} style={{flex:1,padding:"10px 4px",border:"none",background:"none",cursor:"pointer",fontSize:13,color:detayPanel===p.id?"#F8FAFC":"#475569",fontWeight:detayPanel===p.id?700:500,borderBottom:detayPanel===p.id?"2px solid #F8FAFC":"2px solid transparent"}}>{p.label}</button>
              ))}
            </div>
          </div>
        </div>
        <div style={{maxWidth:540,margin:"0 auto",padding:"16px 16px 32px"}}>
          {detayPanel==="bilgi"&&(
            <div style={{display:"flex",flexDirection:"column",gap:10}}>
              {[{label:"Taraflar",val:secili.taraflar},{label:"Mahkeme",val:secili.mahkeme},{label:"Dosya No",val:secili.dosyaNo},{label:"Durum",val:secili.durum==="aktif"?"Aktif":secili.durum==="beklemede"?"Beklemede":"Kapalı"}].filter(f=>f.val).map(f=>(
                <div key={f.label} style={{background:"#fff",borderRadius:12,padding:"12px 14px",boxShadow:"0 1px 3px rgba(0,0,0,0.05)"}}>
                  <p style={{margin:0,fontSize:11,color:"#94A3B8",fontWeight:600,textTransform:"uppercase",letterSpacing:0.5}}>{f.label}</p>
                  <p style={{margin:"3px 0 0",fontSize:14,color:"#0F172A",fontWeight:600}}>{f.val}</p>
                </div>
              ))}
              {secili.notlar&&(
                <div style={{background:"#fff",borderRadius:12,padding:"12px 14px",boxShadow:"0 1px 3px rgba(0,0,0,0.05)"}}>
                  <p style={{margin:0,fontSize:11,color:"#94A3B8",fontWeight:600,textTransform:"uppercase",letterSpacing:0.5}}>Notlar</p>
                  <p style={{margin:"6px 0 0",fontSize:14,color:"#334155",lineHeight:1.6,whiteSpace:"pre-wrap"}}>{secili.notlar}</p>
                </div>
              )}
              <div style={{background:"#EFF6FF",borderRadius:12,padding:"12px 14px",border:"1px solid #BFDBFE"}}>
                <p style={{margin:0,fontSize:12,color:"#3B82F6",fontWeight:600}}>💡 AI ile güncelle</p>
                <p style={{margin:"4px 0 0",fontSize:12,color:"#60A5FA"}}>🤖 butonuna bas, sesli talimat ver veya belge fotoğrafı yükle.</p>
              </div>
              <button onClick={()=>dosyaSil(secili.id)} style={{background:"none",border:"1px solid #FCA5A5",color:"#EF4444",borderRadius:10,padding:"11px",cursor:"pointer",fontSize:13,fontWeight:600,marginTop:4}}>Dosyayı Sil</button>
            </div>
          )}
          {detayPanel==="terminler"&&(
            <div>
              <div style={{display:"flex",flexDirection:"column",gap:8,marginBottom:12}}>
                {terminlerSirali.length===0&&!terminAcik&&(
                  <div style={{textAlign:"center",padding:40,color:"#94A3B8"}}><p style={{fontSize:30,margin:"0 0 6px"}}>📅</p><p style={{margin:0,fontSize:13}}>Henüz termin yok</p></div>
                )}
                {terminlerSirali.map(t=>{const gun=gunFarki(t.tarih),b=urgencyBadge(gun);return(
                  <div key={t.id} style={{background:"#fff",borderRadius:12,padding:"12px 14px",display:"flex",alignItems:"center",justifyContent:"space-between",boxShadow:"0 1px 3px rgba(0,0,0,0.05)",borderLeft:`3px solid ${b?.color||"#CBD5E1"}`}}>
                    <div>
                      <div style={{display:"flex",alignItems:"center",gap:8}}>
                        <span style={{fontSize:14}}>{t.tur==="durusma"?"⚖️":t.tur==="dilekce"?"📄":"📌"}</span>
                        <p style={{margin:0,fontWeight:700,color:"#0F172A",fontSize:14}}>{t.baslik}</p>
                      </div>
                      <div style={{display:"flex",alignItems:"center",gap:8,marginTop:4,marginLeft:22}}>
                        <p style={{margin:0,fontSize:12,color:"#64748B"}}>{formatTarih(t.tarih)}</p>
                        {b&&<span style={{background:b.bg,color:b.color,fontSize:10,fontWeight:700,padding:"1px 6px",borderRadius:8}}>{b.text}</span>}
                      </div>
                    </div>
                    <button onClick={()=>terminSil(t.id)} style={{background:"none",border:"none",color:"#CBD5E1",fontSize:20,cursor:"pointer",padding:"0 4px"}}>×</button>
                  </div>
                );})}
              </div>
              {terminAcik?(
                <div style={{background:"#fff",borderRadius:14,padding:16,boxShadow:"0 1px 4px rgba(0,0,0,0.08)"}}>
                  <p style={{margin:"0 0 12px",fontWeight:700,color:"#0F172A",fontSize:14}}>Yeni Termin</p>
                  <input placeholder="Termin adı" value={terminForm.baslik} onChange={e=>setTerminForm({...terminForm,baslik:e.target.value})} style={{width:"100%",padding:"10px 12px",borderRadius:8,border:"1.5px solid #E2E8F0",fontSize:14,marginBottom:8,boxSizing:"border-box",color:"#0F172A",outline:"none",background:"#F8FAFC"}}/>
                  <input type="date" value={terminForm.tarih} onChange={e=>setTerminForm({...terminForm,tarih:e.target.value})} style={{width:"100%",padding:"10px 12px",borderRadius:8,border:"1.5px solid #E2E8F0",fontSize:14,marginBottom:8,boxSizing:"border-box",color:"#0F172A",outline:"none",background:"#F8FAFC"}}/>
                  <select value={terminForm.tur} onChange={e=>setTerminForm({...terminForm,tur:e.target.value})} style={{width:"100%",padding:"10px 12px",borderRadius:8,border:"1.5px solid #E2E8F0",fontSize:14,marginBottom:12,boxSizing:"border-box",color:"#0F172A",outline:"none",background:"#F8FAFC"}}>
                    <option value="durusma">⚖️ Duruşma</option>
                    <option value="dilekce">📄 Dilekçe son günü</option>
                    <option value="diger">📌 Diğer</option>
                  </select>
                  <div style={{display:"flex",gap:8}}>
                    <button onClick={()=>setTerminAcik(false)} style={{flex:1,padding:"10px",background:"#F1F5F9",border:"none",borderRadius:8,cursor:"pointer",fontWeight:600,color:"#64748B",fontSize:13}}>İptal</button>
                    <button onClick={terminEkle} style={{flex:2,padding:"10px",background:"#0F172A",border:"none",borderRadius:8,cursor:"pointer",fontWeight:700,color:"#fff",fontSize:13}}>Ekle</button>
                  </div>
                </div>
              ):(
                <button onClick={()=>setTerminAcik(true)} style={{width:"100%",padding:"13px",background:"#fff",border:"1.5px dashed #CBD5E1",borderRadius:12,cursor:"pointer",color:"#64748B",fontWeight:600,fontSize:13}}>+ Yeni Termin Ekle</button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── FORM ─────────────────────────────────────────────────────────────────
  if (view==="form") return (
    <div style={{minHeight:"100vh",background:"#F1F5F9",fontFamily:"'Segoe UI',system-ui,sans-serif"}}>
      <div style={{background:"#0F172A",padding:"16px",position:"sticky",top:0,zIndex:10}}>
        <div style={{maxWidth:540,margin:"0 auto",display:"flex",alignItems:"center",gap:12}}>
          <button onClick={()=>setView(duzenle?"detay":"liste")} style={{background:"none",border:"none",color:"#64748B",fontSize:22,cursor:"pointer"}}>‹</button>
          <h2 style={{color:"#F8FAFC",fontSize:18,fontWeight:700,margin:0}}>{duzenle?"Düzenle":"Yeni Dosya"}</h2>
        </div>
      </div>
      <div style={{maxWidth:540,margin:"0 auto",padding:16}}>
        <div style={{display:"flex",flexDirection:"column",gap:10}}>
          {[{label:"Dosya Başlığı *",key:"baslik",ph:"ör. Yılmaz - Kira Alacağı"},{label:"Dosya No",key:"dosyaNo",ph:"ör. 2024/1234"},{label:"Taraflar",key:"taraflar",ph:"Davacı: ... – Davalı: ..."},{label:"Mahkeme",key:"mahkeme",ph:"ör. İstanbul 3. Asliye Hukuk"}].map(f=>(
            <div key={f.key}>
              <p style={{margin:"0 0 4px",fontSize:12,color:"#64748B",fontWeight:600}}>{f.label}</p>
              <input value={form[f.key]} onChange={e=>setForm({...form,[f.key]:e.target.value})} placeholder={f.ph} style={{width:"100%",padding:"11px 13px",borderRadius:10,border:"1.5px solid #E2E8F0",fontSize:14,background:"#fff",color:"#0F172A",outline:"none",boxSizing:"border-box"}}/>
            </div>
          ))}
          <div>
            <p style={{margin:"0 0 6px",fontSize:12,color:"#64748B",fontWeight:600}}>Kategori</p>
            <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
              {Object.entries(KAT).map(([key,val])=>(
                <button key={key} onClick={()=>setForm({...form,kategori:key})} style={{padding:"8px 14px",borderRadius:20,border:"2px solid",fontSize:13,fontWeight:700,cursor:"pointer",borderColor:form.kategori===key?val.color:"#E2E8F0",background:form.kategori===key?val.bg:"#fff",color:form.kategori===key?val.color:"#64748B"}}>{val.label}</button>
              ))}
            </div>
          </div>
          <div>
            <p style={{margin:"0 0 6px",fontSize:12,color:"#64748B",fontWeight:600}}>Durum</p>
            <div style={{display:"flex",gap:8}}>
              {[["aktif","Aktif"],["beklemede","Beklemede"],["kapali","Kapalı"]].map(([val,label])=>(
                <button key={val} onClick={()=>setForm({...form,durum:val})} style={{flex:1,padding:"9px",borderRadius:10,border:"2px solid",cursor:"pointer",fontWeight:600,fontSize:13,borderColor:form.durum===val?"#0F172A":"#E2E8F0",background:form.durum===val?"#0F172A":"#fff",color:form.durum===val?"#fff":"#64748B"}}>{label}</button>
              ))}
            </div>
          </div>
          <div>
            <p style={{margin:"0 0 4px",fontSize:12,color:"#64748B",fontWeight:600}}>Notlar</p>
            <textarea value={form.notlar} onChange={e=>setForm({...form,notlar:e.target.value})} placeholder="Ek notlar..." rows={4} style={{width:"100%",padding:"11px 13px",borderRadius:10,border:"1.5px solid #E2E8F0",fontSize:14,background:"#fff",color:"#0F172A",outline:"none",resize:"vertical",boxSizing:"border-box",fontFamily:"inherit"}}/>
          </div>
          <button onClick={formKaydet} disabled={!form.baslik.trim()} style={{padding:"14px",border:"none",borderRadius:12,fontSize:15,fontWeight:700,marginTop:4,cursor:form.baslik.trim()?"pointer":"default",background:form.baslik.trim()?"#0F172A":"#E2E8F0",color:form.baslik.trim()?"#fff":"#94A3B8"}}>
            {duzenle?"Kaydet":"Dosya Oluştur"}
          </button>
        </div>
      </div>
    </div>
  );

  return null;
}
