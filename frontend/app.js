// SmartView Markets — app.js
// Plain React (no build step) — same pattern as HealthTrack

const { useState, useEffect, useRef, useCallback } = React;

// ── Config ──────────────────────────────────────────────
const API  = '';   // same origin — backend serves frontend
const WS_URL = `ws://${location.host}/ws`;

// ── API helper ──────────────────────────────────────────
async function apiFetch(method, path, body) {
  const token = localStorage.getItem('svm_token');
  const opts = {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    }
  };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(`${API}/api${path}`, opts);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

// ── Utility ─────────────────────────────────────────────
const fmt   = v => '$' + parseFloat(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtQ  = v => parseFloat(v).toFixed(6);
const fmtSm = v => parseFloat(v) < 1 ? parseFloat(v).toFixed(4) : parseFloat(v).toFixed(2);
const fmtM  = v => v >= 1e9 ? (v/1e9).toFixed(1)+'B' : v >= 1e6 ? (v/1e6).toFixed(1)+'M' : v.toLocaleString();

// ── Chart math ───────────────────────────────────────────
const sma = (d, n) => d.map((_, i) => i < n-1 ? null : d.slice(i-n+1, i+1).reduce((a,b)=>a+b,0)/n);
const ema = (d, n) => { const k=2/(n+1), r=[]; d.forEach((v,i)=>r.push(i===0?v:v*k+r[i-1]*(1-k))); return r; };
const bollinger = (c, n=20, k=2) => c.map((_,i) => { if(i<n-1)return null; const s=c.slice(i-n+1,i+1),m=s.reduce((a,b)=>a+b,0)/n,sd=Math.sqrt(s.reduce((a,b)=>a+(b-m)**2,0)/n); return{mid:m,upper:m+k*sd,lower:m-k*sd}; });
const rsiCalc = (c, n=14) => { const r=c.map(()=>null); for(let i=n;i<c.length;i++){const d=c.slice(i-n,i).map((v,j)=>c[i-n+j+1]-v);const g=d.filter(x=>x>0).reduce((a,b)=>a+b,0)/n,l=Math.abs(d.filter(x=>x<0).reduce((a,b)=>a+b,0))/n;r[i]=l===0?100:100-100/(1+g/l);} return r; };
const macdCalc = c => { const e12=ema(c,12),e26=ema(c,26),ml=e12.map((v,i)=>v-e26[i]),sig=ema(ml,9); return ml.map((v,i)=>({macd:v,signal:sig[i],hist:v-sig[i]})); };

function detectSR(c) {
  const levels=[], tol=.002;
  c.map((x,i)=>{ if(i<2||i>c.length-3)return null; const isH=x.high>c[i-1].high&&x.high>c[i-2].high&&x.high>c[i+1].high&&x.high>c[i+2].high; const isL=x.low<c[i-1].low&&x.low<c[i-2].low&&x.low<c[i+1].low&&x.low<c[i+2].low; return isH?{price:x.high,type:'r'}:isL?{price:x.low,type:'s'}:null; }).filter(Boolean).forEach(p=>{const ex=levels.find(l=>Math.abs(l.price-p.price)/p.price<tol);if(ex)ex.strength++;else levels.push({...p,strength:1});});
  return levels.filter(l=>l.strength>=2).sort((a,b)=>b.strength-a.strength).slice(0,8);
}

function detectPatterns(c) {
  const pts=[], n=c.length, cls=c.map(x=>x.close);
  for(let i=n-5;i<n;i++){const body=Math.abs(c[i].close-c[i].open),range=c[i].high-c[i].low;if(range>0&&body/range<.1)pts.push({name:'Doji',type:'neut',desc:'Indecision'});}
  for(let i=n-5;i<n;i++){const body=Math.abs(c[i].close-c[i].open),lw=Math.min(c[i].open,c[i].close)-c[i].low,uw=c[i].high-Math.max(c[i].open,c[i].close);if(lw>body*2&&uw<body*.5&&body>0)pts.push({name:'Hammer',type:'bull',desc:'Bullish reversal'});}
  for(let i=n-5;i<n;i++){const body=Math.abs(c[i].close-c[i].open),uw=c[i].high-Math.max(c[i].open,c[i].close),lw=Math.min(c[i].open,c[i].close)-c[i].low;if(uw>body*2&&lw<body*.5&&body>0)pts.push({name:'Shooting Star',type:'bear',desc:'Bearish reversal'});}
  for(let i=n-6;i<n-1;i++){const p=c[i],cu=c[i+1];if(p.close<p.open&&cu.close>cu.open&&cu.open<p.close&&cu.close>p.open)pts.push({name:'Bullish Engulfing',type:'bull',desc:'Strong reversal'});if(p.close>p.open&&cu.close<cu.open&&cu.open>p.close&&cu.close<p.open)pts.push({name:'Bearish Engulfing',type:'bear',desc:'Strong reversal'});}
  if(n>=3){const l3=c.slice(n-3);if(l3.every(x=>x.close>x.open)&&l3[1].close>l3[0].close&&l3[2].close>l3[1].close)pts.push({name:'3 White Soldiers',type:'bull',desc:'Bullish continuation'});if(l3.every(x=>x.close<x.open)&&l3[1].close<l3[0].close&&l3[2].close<l3[1].close)pts.push({name:'3 Black Crows',type:'bear',desc:'Bearish continuation'});}
  const ma20v=sma(cls,20).filter(v=>v!==null);
  if(ma20v.length>=5){const sl=ma20v[ma20v.length-1]-ma20v[ma20v.length-5],pct=(sl/ma20v[ma20v.length-5]*100);if(pct>.5)pts.push({name:'Uptrend (MA20)',type:'bull',desc:`+${pct.toFixed(2)}%`});if(pct<-.5)pts.push({name:'Downtrend (MA20)',type:'bear',desc:`${pct.toFixed(2)}%`});}
  return pts.slice(0,8);
}

// ══════════════════════════════════════════════════════
// COMPONENTS
// ══════════════════════════════════════════════════════

// ── Toast ────────────────────────────────────────────
function Toast({ message, color, onDone }) {
  useEffect(() => { const t = setTimeout(onDone, 3500); return () => clearTimeout(t); }, []);
  return <div className="toast" style={{ background: color || '#00c48c' }}>{message}</div>;
}

// ── Auth ─────────────────────────────────────────────
function AuthPage({ onLogin }) {
  const [tab, setTab]       = useState('login');
  const [form, setForm]     = useState({ email:'', password:'', username:'', startBal:10000 });
  const [error, setError]   = useState('');
  const [loading, setLoading] = useState(false);
  const set = (k,v) => setForm(f=>({...f,[k]:v}));

  const doLogin = async () => {
    setError(''); setLoading(true);
    try {
      const data = await apiFetch('POST', '/auth/login', { email: form.email, password: form.password });
      localStorage.setItem('svm_token', data.token);
      localStorage.setItem('svm_user', JSON.stringify(data.user));
      onLogin(data.user);
    } catch(e) { setError(e.message); }
    setLoading(false);
  };

  const doRegister = async () => {
    setError(''); setLoading(true);
    try {
      const data = await apiFetch('POST', '/auth/register', { email: form.email, password: form.password, username: form.username, start_balance: form.startBal });
      localStorage.setItem('svm_token', data.token);
      localStorage.setItem('svm_user', JSON.stringify(data.user));
      onLogin(data.user);
    } catch(e) { setError(e.message); }
    setLoading(false);
  };

  const doOAuth = async (provider) => {
    try { const d = await apiFetch('POST', '/auth/oauth/url', { provider }); window.location.href = d.url; } catch(e) { setError(e.message); }
  };

  const GoogleIcon = () => <svg width="15" height="15" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>;
  const GhIcon = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"/></svg>;

  return (
    <div className="auth-overlay">
      <div className="auth-box">
        <div className="auth-logo">📈 SmartView Markets</div>
        <div className="auth-sub">Paper trading platform · Live market data</div>
        <div className="auth-tabs">
          <button className={`auth-tab ${tab==='login'?'active':''}`} onClick={()=>setTab('login')}>Sign In</button>
          <button className={`auth-tab ${tab==='register'?'active':''}`} onClick={()=>setTab('register')}>Register</button>
        </div>
        {error && <div className="auth-err">{error}</div>}

        {tab === 'login' ? (
          <>
            <div className="field"><label>Email</label><input className="inp" type="email" placeholder="you@email.com" value={form.email} onChange={e=>set('email',e.target.value)}/></div>
            <div className="field"><label>Password</label><input className="inp" type="password" placeholder="Password" value={form.password} onChange={e=>set('password',e.target.value)} onKeyDown={e=>e.key==='Enter'&&doLogin()}/></div>
            <button className="btn-primary" onClick={doLogin} disabled={loading}>{loading?'Signing in…':'Sign In →'}</button>
            <div className="divider">or</div>
            <button className="oauth-btn" onClick={()=>doOAuth('google')}><GoogleIcon/>Continue with Google</button>
            <button className="oauth-btn" onClick={()=>doOAuth('github')}><GhIcon/>Continue with GitHub</button>
            <div className="auth-link">No account? <a onClick={()=>setTab('register')}>Register</a></div>
          </>
        ) : (
          <>
            <div className="field"><label>Username</label><input className="inp" placeholder="smarttrader" value={form.username} onChange={e=>set('username',e.target.value)} maxLength={20}/></div>
            <div className="field"><label>Email</label><input className="inp" type="email" placeholder="you@email.com" value={form.email} onChange={e=>set('email',e.target.value)}/></div>
            <div className="field"><label>Password</label><input className="inp" type="password" placeholder="Min 6 characters" value={form.password} onChange={e=>set('password',e.target.value)}/></div>
            <div className="field">
              <label>Starting Balance (USD)</label>
              <div className="preset-bals">
                {[1000,5000,10000,50000,100000].map(b=><button key={b} className={`iv-btn ${form.startBal===b?'active':''}`} onClick={()=>set('startBal',b)}>${b>=1000?b/1000+'K':b}</button>)}
              </div>
              <input className="inp" type="number" value={form.startBal} onChange={e=>set('startBal',parseFloat(e.target.value))} min="100"/>
            </div>
            <button className="btn-primary" onClick={doRegister} disabled={loading}>{loading?'Creating account…':'Create Account →'}</button>
            <div className="divider">or</div>
            <button className="oauth-btn" onClick={()=>doOAuth('google')}><GoogleIcon/>Continue with Google</button>
            <button className="oauth-btn" onClick={()=>doOAuth('github')}><GhIcon/>Continue with GitHub</button>
            <div className="auth-link">Already have an account? <a onClick={()=>setTab('login')}>Sign in</a></div>
          </>
        )}
      </div>
    </div>
  );
}

// ── LiveChart ─────────────────────────────────────────
function LiveChart({ positions, alerts, livePrices }) {
  const mainRef    = useRef(null);
  const overlayRef = useRef(null);
  const volRef     = useRef(null);
  const rsiRef     = useRef(null);
  const macdRef    = useRef(null);
  const wrapRef    = useRef(null);
  const stateRef   = useRef({});

  const [symbol,   setSymbol]   = useState('BTCUSDT');
  const [interval, setInterval] = useState('15m');
  const [candles,  setCandles]  = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [priceInfo, setPriceInfo] = useState({ price:'—', chg:'', hl:'' });
  const [ind, setInd] = useState({ ma:true, bb:true, rsi:true, macd:true, vp:true, sr:true });
  const [drawMode, setDrawMode] = useState(false);
  const [trendlines, setTrendlines] = useState([]);
  const [drawing, setDrawing] = useState(null);
  const [srLevels, setSrLevels] = useState([]);
  const [drawHint, setDrawHint] = useState('');

  const PAIRS = ['BTCUSDT','ETHUSDT','SOLUSDT','BNBUSDT','XRPUSDT','ADAUSDT','DOGEUSDT','AVAXUSDT','DOTUSDT','LINKUSDT'];
  const INTERVALS = ['1m','5m','15m','1h','4h','1d'];

  const fetchCandles = useCallback(async () => {
    setLoading(true);
    try {
      const d = await apiFetch('GET', `/market/klines/${symbol}?interval=${interval}&limit=200`);
      setCandles(d.candles || []);
      setSrLevels(detectSR(d.candles || []));
      const last = d.candles?.[d.candles.length-1];
      const first = d.candles?.[0];
      if (last && first) {
        const chg = last.close - first.open, pct = (chg/first.open*100).toFixed(2);
        setPriceInfo({ price: fmt(last.close), chg: `${chg>=0?'+':''}${chg.toFixed(2)} (${chg>=0?'+':''}${pct}%)`, chgPos: chg>=0, hl: `H: ${fmt(Math.max(...d.candles.map(c=>c.high)))}  L: ${fmt(Math.min(...d.candles.map(c=>c.low)))}` });
      }
    } catch {}
    setLoading(false);
  }, [symbol, interval]);

  useEffect(() => { fetchCandles(); setTrendlines([]); }, [fetchCandles]);

  // Draw whenever candles/indicators change
  useEffect(() => { if (candles.length && mainRef.current) draw(); }, [candles, ind, trendlines, srLevels, positions, alerts]);
  useEffect(() => {
    const obs = new ResizeObserver(() => { if (candles.length) draw(); });
    if (wrapRef.current) obs.observe(wrapRef.current);
    return () => obs.disconnect();
  }, [candles]);

  function draw() {
    const wrap = wrapRef.current; if (!wrap) return;
    const W = wrap.clientWidth, H = wrap.clientHeight;
    const PAD_L=12, PAD_R=76, PAD_T=14, PAD_B=24;
    [mainRef, overlayRef].forEach(r=>{ if(!r.current)return; r.current.width=W; r.current.height=H; r.current.style.width=W+'px'; r.current.style.height=H+'px'; });
    [volRef,rsiRef,macdRef].forEach((r,i)=>{ if(!r.current)return; const h=[52,72,72][i]; r.current.width=W; r.current.height=h; r.current.style.width=W+'px'; r.current.style.height=h+'px'; });

    const cw=W-PAD_L-PAD_R, ch=H-PAD_T-PAD_B;
    const n=candles.length, gap=Math.floor(cw/n), bw=Math.max(2,gap-2);
    const closes=candles.map(c=>c.close);
    const ma20=sma(closes,20), ma50=sma(closes,50), bb=bollinger(closes,20,2);
    let pMin=Math.min(...candles.map(c=>c.low)), pMax=Math.max(...candles.map(c=>c.high));
    if(ind.bb)bb.forEach(b=>{if(b){pMin=Math.min(pMin,b.lower);pMax=Math.max(pMax,b.upper);}});
    if(ind.sr)srLevels.forEach(l=>{pMin=Math.min(pMin,l.price);pMax=Math.max(pMax,l.price);});
    const pad=(pMax-pMin)*.04; pMin-=pad; pMax+=pad;
    const pRange=pMax-pMin||1;
    const py=v=>PAD_T+ch-((v-pMin)/pRange)*ch;
    const xi=i=>PAD_L+i*gap+gap/2;

    stateRef.current = { py,xi,pMin,pRange,PAD_L,PAD_R,PAD_T,PAD_B,W,H,cw,ch,gap,bw,candles,closes,ma20,ma50,bb };

    const ctx=mainRef.current.getContext('2d');
    ctx.fillStyle='#12151e'; ctx.fillRect(0,0,W,H);

    // Grid
    for(let i=0;i<=5;i++){const v=pMin+(pRange*i/5),y=py(v);ctx.beginPath();ctx.strokeStyle='rgba(255,255,255,.05)';ctx.lineWidth=.5;ctx.moveTo(PAD_L,y);ctx.lineTo(PAD_L+cw,y);ctx.stroke();ctx.fillStyle='#6b7a99';ctx.font='10px "DM Mono",monospace';ctx.textAlign='left';ctx.fillText('$'+v.toLocaleString(undefined,{maximumFractionDigits:v>100?0:4}),PAD_L+cw+4,y+3);}
    const lstep=Math.ceil(n/6); ctx.fillStyle='#6b7a99'; ctx.font='10px "DM Mono",monospace'; ctx.textAlign='center';
    candles.forEach((c,i)=>{if(i%lstep===0){const x=xi(i),d=new Date(c.t),lbl=interval==='1d'?d.toLocaleDateString([],{month:'short',day:'numeric'}):d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});ctx.fillText(lbl,x,H-5);}});

    // S/R
    if(ind.sr)srLevels.forEach(l=>{const y=py(l.price),col=l.type==='r'?'#f03e3e':'#00c48c';ctx.beginPath();ctx.setLineDash([4,4]);ctx.strokeStyle=col+'aa';ctx.lineWidth=l.strength>=3?1.5:.8;ctx.moveTo(PAD_L,y);ctx.lineTo(PAD_L+cw,y);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle=col;ctx.font='9px "DM Mono",monospace';ctx.textAlign='left';ctx.fillText((l.type==='r'?'R':'S')+' $'+l.price.toLocaleString(undefined,{maximumFractionDigits:0}),PAD_L+cw+4,y+3);});

    // Alert lines
    (alerts||[]).filter(a=>!a.triggered&&a.pair===symbol).forEach(a=>{const y=py(a.price);ctx.beginPath();ctx.setLineDash([2,5]);ctx.strokeStyle=a.direction==='above'?'#00c48c66':'#f03e3e66';ctx.lineWidth=1;ctx.moveTo(PAD_L,y);ctx.lineTo(PAD_L+cw,y);ctx.stroke();ctx.setLineDash([]);});

    // Position lines
    (positions||[]).filter(p=>p.pair===symbol).forEach(pos=>{const y=py(pos.entry_price);ctx.beginPath();ctx.setLineDash([]);ctx.strokeStyle='#4da6ff';ctx.lineWidth=1.2;ctx.moveTo(PAD_L,y);ctx.lineTo(PAD_L+cw,y);ctx.stroke();ctx.fillStyle='#4da6ff';ctx.font='9px "DM Mono",monospace';ctx.textAlign='right';ctx.fillText('ENTRY '+fmt(pos.entry_price),PAD_L+cw-2,y-2);if(pos.stop_loss){const ys=py(pos.stop_loss);ctx.beginPath();ctx.setLineDash([3,3]);ctx.strokeStyle='#f03e3e';ctx.lineWidth=1;ctx.moveTo(PAD_L,ys);ctx.lineTo(PAD_L+cw,ys);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#f03e3e';ctx.fillText('SL',PAD_L+cw-2,ys-2);}if(pos.take_profit){const yt=py(pos.take_profit);ctx.beginPath();ctx.setLineDash([3,3]);ctx.strokeStyle='#00c48c';ctx.lineWidth=1;ctx.moveTo(PAD_L,yt);ctx.lineTo(PAD_L+cw,yt);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#00c48c';ctx.fillText('TP',PAD_L+cw-2,yt-2);}});

    // Vol profile
    if(ind.vp){const bins=14,ph=Math.max(...candles.map(c=>c.high)),pl=Math.min(...candles.map(c=>c.low)),bs=(ph-pl)/bins,prof=Array(bins).fill(0);candles.forEach(c=>{const bi=Math.min(bins-1,Math.floor((c.close-pl)/bs));prof[bi]+=c.volume;});const pm=Math.max(...prof);ctx.save();ctx.globalAlpha=.18;prof.forEach((v,i)=>{const bw2=Math.floor((v/pm)*(cw*.1));const y0=py(pl+(i+1)*bs),y1=py(pl+i*bs);ctx.fillStyle='#fb923c';ctx.fillRect(PAD_L,y0,bw2,Math.max(1,y1-y0));});ctx.restore();}

    // BB
    if(ind.bb){ctx.beginPath();let s=false;bb.forEach((b,i)=>{if(!b)return;const x=xi(i);if(!s){ctx.moveTo(x,py(b.upper));s=true;}else ctx.lineTo(x,py(b.upper));});for(let i=bb.length-1;i>=0;i--){const b=bb[i];if(!b)continue;ctx.lineTo(xi(i),py(b.lower));}ctx.closePath();ctx.fillStyle='rgba(167,139,250,.08)';ctx.fill();['upper','lower','mid'].forEach(k=>{ctx.beginPath();let s2=false;bb.forEach((b,i)=>{if(!b)return;const x=xi(i),yv=py(b[k]);if(!s2){ctx.moveTo(x,yv);s2=true;}else ctx.lineTo(x,yv);});ctx.strokeStyle=k==='mid'?'rgba(167,139,250,.4)':'#a78bfa';ctx.lineWidth=k==='mid'?.7:1;if(k!=='mid')ctx.setLineDash([3,3]);ctx.stroke();ctx.setLineDash([]);});}

    // MA
    if(ind.ma)[[ma20,'#f59e0b'],[ma50,'#fb923c']].forEach(([ma,col])=>{ctx.beginPath();let s=false;ma.forEach((v,i)=>{if(v===null)return;const x=xi(i),yv=py(v);if(!s){ctx.moveTo(x,yv);s=true;}else ctx.lineTo(x,yv);});ctx.strokeStyle=col;ctx.lineWidth=1.5;ctx.stroke();});

    // Candles
    candles.forEach((c,i)=>{const x=xi(i),isUp=c.close>=c.open,col=isUp?'#00c48c':'#f03e3e';const top=py(Math.max(c.open,c.close)),bot=py(Math.min(c.open,c.close)),h=Math.max(1,bot-top);ctx.beginPath();ctx.strokeStyle=col;ctx.lineWidth=1;ctx.moveTo(x,py(c.high));ctx.lineTo(x,top);ctx.stroke();ctx.moveTo(x,bot);ctx.lineTo(x,py(c.low));ctx.stroke();ctx.fillStyle=col;ctx.fillRect(x-bw/2,top,bw,h);});

    // Trendlines
    trendlines.forEach(tl=>{if(!tl.x2)return;ctx.beginPath();ctx.strokeStyle='#f472b6';ctx.lineWidth=1.5;ctx.setLineDash([5,3]);ctx.moveTo(tl.x1,tl.y1);ctx.lineTo(tl.x2,tl.y2);ctx.stroke();ctx.setLineDash([]);[tl.x1,tl.x2].forEach((x,ii)=>{const y=ii?tl.y2:tl.y1;ctx.beginPath();ctx.arc(x,y,3,0,Math.PI*2);ctx.fillStyle='#f472b6';ctx.fill();});});

    // Sub-charts
    drawVolume(cw, xi, bw, candles);
    if(ind.rsi) drawRSI(closes, cw, xi, PAD_L, rsiRef);
    else rsiRef.current && (rsiRef.current.style.display='none');
    if(ind.macd) drawMACD(closes, cw, xi, bw, PAD_L, macdRef);
    else macdRef.current && (macdRef.current.style.display='none');
  }

  function drawVolume(cw, xi, bw, candles) {
    if(!volRef.current)return;
    const ctx=volRef.current.getContext('2d');
    ctx.fillStyle='#12151e';ctx.fillRect(0,0,volRef.current.width,52);
    const vmax=Math.max(...candles.map(c=>c.volume));
    candles.forEach((c,i)=>{const x=xi(i),vh=Math.max(1,(c.volume/vmax)*44);ctx.fillStyle=(c.close>=c.open?'#00c48c':'#f03e3e')+'88';ctx.fillRect(x-bw/2,46-vh,bw,vh);});
    ctx.fillStyle='#6b7a99';ctx.font='10px "DM Mono",monospace';ctx.textAlign='left';ctx.fillText('Volume',14,12);
  }

  function drawRSI(closes, cw, xi, PAD_L, ref) {
    if(!ref.current)return;
    ref.current.style.display='block';
    const ctx=ref.current.getContext('2d'),W=ref.current.width;
    const rv=rsiCalc(closes,14);
    ctx.fillStyle='#12151e';ctx.fillRect(0,0,W,72);
    const RT=8,RH=72-RT-14,ry=v=>RT+RH-(v/100)*RH;
    ctx.fillStyle='rgba(240,62,62,.1)';ctx.fillRect(PAD_L,ry(70),cw,ry(60)-ry(70));
    ctx.fillStyle='rgba(0,196,140,.1)';ctx.fillRect(PAD_L,ry(40),cw,ry(30)-ry(40));
    [30,50,70].forEach(v=>{ctx.beginPath();ctx.strokeStyle='rgba(255,255,255,.05)';ctx.lineWidth=.5;ctx.moveTo(PAD_L,ry(v));ctx.lineTo(PAD_L+cw,ry(v));ctx.stroke();ctx.fillStyle='#6b7a99';ctx.font='9px "DM Mono",monospace';ctx.textAlign='left';ctx.fillText(v,PAD_L+cw+4,ry(v)+3);});
    ctx.beginPath();let rs=false;rv.forEach((v,i)=>{if(v===null)return;const x=xi(i);if(!rs){ctx.moveTo(x,ry(v));rs=true;}else ctx.lineTo(x,ry(v));});ctx.strokeStyle='#4da6ff';ctx.lineWidth=1.5;ctx.stroke();
    ctx.fillStyle='#6b7a99';ctx.font='10px "DM Mono",monospace';ctx.fillText('RSI(14)',14,12);
    const lr=rv.filter(v=>v!==null).pop();if(lr!=null){ctx.fillStyle=lr>70?'#f03e3e':lr<30?'#00c48c':'#4da6ff';ctx.fillText(lr.toFixed(1),60,12);}
  }

  function drawMACD(closes, cw, xi, bw, PAD_L, ref) {
    if(!ref.current)return;
    ref.current.style.display='block';
    const ctx=ref.current.getContext('2d'),W=ref.current.width;
    const md=macdCalc(closes);
    const mmax=Math.max(...md.map(d=>Math.abs(d.hist)))||1;
    const MT=8,MH=72-MT-14,my=v=>MT+MH/2-(v/mmax)*(MH/2);
    ctx.fillStyle='#12151e';ctx.fillRect(0,0,W,72);
    ctx.beginPath();ctx.strokeStyle='rgba(255,255,255,.05)';ctx.lineWidth=.5;ctx.moveTo(PAD_L,MT+MH/2);ctx.lineTo(PAD_L+cw,MT+MH/2);ctx.stroke();
    md.forEach((d,i)=>{const x=xi(i),yc=MT+MH/2,yv=my(d.hist),h=Math.abs(yc-yv);ctx.fillStyle=d.hist>=0?'rgba(0,196,140,.65)':'rgba(240,62,62,.65)';ctx.fillRect(x-bw/2,Math.min(yc,yv),bw,Math.max(1,h));});
    [[md.map(d=>d.macd),'#34d399'],[md.map(d=>d.signal),'#f59e0b']].forEach(([vals,col])=>{ctx.beginPath();let s=false;vals.forEach((v,i)=>{const x=xi(i),yv=my(v);if(!s){ctx.moveTo(x,yv);s=true;}else ctx.lineTo(x,yv);});ctx.strokeStyle=col;ctx.lineWidth=1.2;ctx.stroke();});
    ctx.fillStyle='#6b7a99';ctx.font='10px "DM Mono",monospace';ctx.textAlign='left';ctx.fillText('MACD(12,26,9)',14,12);
  }

  // Crosshair
  function handleMouseMove(e) {
    const ov=overlayRef.current;if(!ov)return;
    const {py,xi,pMin,pRange,PAD_L,PAD_R,PAD_T,PAD_B,W,H,cw,ch,gap,candles:c,closes,ma20,ma50,bb}=stateRef.current;
    if(!W)return;
    const rect=ov.getBoundingClientRect(),mx=e.clientX-rect.left,my=e.clientY-rect.top;
    const octx=ov.getContext('2d');
    octx.clearRect(0,0,W,H);
    if(!drawMode){
      octx.setLineDash([3,3]);octx.strokeStyle='rgba(255,255,255,.12)';octx.lineWidth=.5;
      octx.beginPath();octx.moveTo(mx,0);octx.lineTo(mx,H-PAD_B);octx.stroke();
      octx.beginPath();octx.moveTo(PAD_L,my);octx.lineTo(PAD_L+cw,my);octx.stroke();
      octx.setLineDash([]);
      const price=pMin+((H-PAD_B-my)/ch)*pRange;
      octx.fillStyle='#1e2334';octx.fillRect(PAD_L+cw,my-9,W-PAD_L-cw,18);
      octx.fillStyle='#e2e8f0';octx.font='10px "DM Mono",monospace';octx.textAlign='left';
      octx.fillText('$'+price.toLocaleString(undefined,{maximumFractionDigits:2}),PAD_L+cw+4,my+3);
      const idx=Math.max(0,Math.min((c||[]).length-1,Math.floor((mx-PAD_L)/gap)));
      const candle=(c||[])[idx];
      if(candle){
        const tip=document.getElementById('chart-tip');
        if(tip){tip.style.display='block';const tx=mx+14>W-165?mx-158:mx+14;tip.style.left=tx+'px';tip.style.top=Math.max(0,my-10)+'px';const isUp=candle.close>=candle.open;tip.innerHTML=`<div style="margin-bottom:3px;color:#6b7a99;font-size:10px">${new Date(candle.t).toLocaleString()}</div><div>O:<b>${fmtSm(candle.open)}</b> H:<b style="color:#00c48c">${fmtSm(candle.high)}</b></div><div>L:<b style="color:#f03e3e">${fmtSm(candle.low)}</b> C:<b style="color:${isUp?'#00c48c':'#f03e3e'}">${fmtSm(candle.close)}</b></div>${ma20?.[idx]!=null?`<div style="color:#f59e0b">MA20: ${ma20[idx].toFixed(2)}</div>`:''}${bb?.[idx]!=null?`<div style="color:#a78bfa">BB: ${bb[idx].upper.toFixed(2)}/${bb[idx].lower.toFixed(2)}</div>`:''}`;}
      }
    } else {
      if(drawing){octx.beginPath();octx.strokeStyle='#f472b6';octx.lineWidth=1.5;octx.setLineDash([5,3]);octx.moveTo(drawing.x1,drawing.y1);octx.lineTo(mx,my);octx.stroke();octx.setLineDash([]);}
    }
  }

  function handleMouseLeave() {
    const ov=overlayRef.current;if(!ov)return;
    const {W,H}=stateRef.current;
    ov.getContext('2d').clearRect(0,0,W||800,H||300);
    const tip=document.getElementById('chart-tip');if(tip)tip.style.display='none';
  }

  function handleClick(e) {
    if(!drawMode)return;
    const ov=overlayRef.current;if(!ov)return;
    const rect=ov.getBoundingClientRect(),mx=e.clientX-rect.left,my=e.clientY-rect.top;
    if(!drawing){setDrawing({x1:mx,y1:my});setDrawHint('Click end point…');}
    else{setTrendlines(t=>[...t,{...drawing,x2:mx,y2:my}]);setDrawing(null);setDrawHint('Click start point…');}
  }

  function exportPNG() {
    const {W,H}=stateRef.current;
    const totalH=H+52+(ind.rsi?76:0)+(ind.macd?76:0);
    const exp=document.createElement('canvas');exp.width=W;exp.height=totalH;
    const ectx=exp.getContext('2d');ectx.fillStyle='#0c0e14';ectx.fillRect(0,0,W,totalH);
    ectx.drawImage(mainRef.current,0,0);ectx.drawImage(volRef.current,0,H);
    let yoff=H+52;if(ind.rsi&&rsiRef.current){ectx.drawImage(rsiRef.current,0,yoff);yoff+=76;}if(ind.macd&&macdRef.current)ectx.drawImage(macdRef.current,0,yoff);
    const link=document.createElement('a');link.download=`SVM_${symbol}_${interval}.png`;link.href=exp.toDataURL();link.click();
  }

  const toggleInd = (key) => setInd(i=>({...i,[key]:!i[key]}));
  const IND_CONFIG = [['ma','MA 20/50','#f59e0b'],['bb','Bollinger','#a78bfa'],['rsi','RSI','#4da6ff'],['macd','MACD','#34d399'],['vp','Vol Profile','#fb923c'],['sr','S/R','#facc15']];

  return (
    <div className="chart-col">
      <div className="chart-controls">
        <select className="pair-select" value={symbol} onChange={e=>{setSymbol(e.target.value);setTrendlines([]);}}>
          {PAIRS.map(p=><option key={p} value={p}>{p.replace('USDT','/USDT')}</option>)}
        </select>
        <div className="iv-btns">
          {INTERVALS.map(iv=><button key={iv} className={`iv-btn ${interval===iv?'active':''}`} onClick={()=>setInterval(iv)}>{iv}</button>)}
        </div>
        <div className="ind-pills">
          {IND_CONFIG.map(([key,label,color])=>(
            <button key={key} className="ind-pill" style={{borderColor:color,color:ind[key]?color:'#555',opacity:ind[key]?1:.4}} onClick={()=>toggleInd(key)}>{label}</button>
          ))}
          <button className="ind-pill" style={{borderColor:'#f472b6',color:drawMode?'#f472b6':'#555',background:drawMode?'rgba(244,114,182,.12)':'transparent',opacity:1}} onClick={()=>{setDrawMode(!drawMode);setDrawing(null);setDrawHint(!drawMode?'Click start point…':'');}}>✏ Draw</button>
          {trendlines.length>0&&<button className="ind-pill" style={{borderColor:'#f03e3e',color:'#f03e3e'}} onClick={()=>{setTrendlines([]);setDrawing(null);}}>Clear</button>}
          <button className="ind-pill" style={{borderColor:'#4da6ff',color:'#4da6ff'}} onClick={exportPNG}><i className="ti ti-download"></i> PNG</button>
        </div>
      </div>
      <div className="price-bar">
        <span className="price-main">{priceInfo.price}</span>
        <span className={`price-chg ${priceInfo.chgPos?'up':'dn'}`}>{priceInfo.chg}</span>
        <span className="price-hl">{priceInfo.hl}</span>
      </div>
      <div className="draw-hint">{drawHint}</div>
      <div className="chart-wrap" ref={wrapRef} style={{cursor:drawMode?'crosshair':'default'}}
        onMouseMove={handleMouseMove} onMouseLeave={handleMouseLeave} onClick={handleClick}>
        {loading && <div style={{position:'absolute',inset:0,display:'flex',alignItems:'center',justifyContent:'center',color:'#6b7a99',fontSize:12}}>Loading chart…</div>}
        <canvas ref={mainRef} style={{display:'block',width:'100%'}}/>
        <canvas ref={overlayRef} style={{position:'absolute',top:0,left:0,pointerEvents:'none'}}/>
        <div id="chart-tip" style={{position:'absolute',background:'#181c28',border:'1px solid rgba(255,255,255,.12)',borderRadius:8,padding:'8px 10px',fontSize:11,pointerEvents:'none',display:'none',zIndex:20,minWidth:150,lineHeight:1.7}}/>
      </div>
      <div className="sub-panel"><canvas ref={volRef} style={{display:'block',height:52}}/></div>
      {ind.rsi && <div className="sub-panel"><canvas ref={rsiRef} style={{display:'block',height:72}}/></div>}
      {ind.macd && <div className="sub-panel"><canvas ref={macdRef} style={{display:'block',height:72}}/></div>}
    </div>
  );
}

// ── Order Panel ───────────────────────────────────────
function OrderPanel({ account, livePrices, onTradeComplete, toast }) {
  const [tab, setTab] = useState('market');
  const [pair, setPair]   = useState('BTCUSDT');
  const [amount, setAmount] = useState('');
  const [limitPrice, setLimitPrice] = useState('');
  const [side, setSide]   = useState('buy');
  const [sl, setSl]       = useState('');
  const [tp, setTp]       = useState('');
  const [selPos, setSelPos] = useState('');

  const PAIRS = ['BTCUSDT','ETHUSDT','SOLUSDT','BNBUSDT','XRPUSDT','ADAUSDT','DOGEUSDT'];
  const livePrice = livePrices[pair];

  const placeMarket = async (side) => {
    try {
      const d = await apiFetch('POST', '/trades/market', { pair, side, amount_usd: parseFloat(amount) });
      toast(d.message, side==='buy'?'#00c48c':'#f03e3e');
      setAmount(''); onTradeComplete();
    } catch(e) { toast(e.message, '#f03e3e'); }
  };

  const placeLimit = async () => {
    try {
      await apiFetch('POST', '/trades/limit', { pair, side, amount_usd: parseFloat(amount), limit_price: parseFloat(limitPrice) });
      toast(`Limit ${side.toUpperCase()} placed @ ${fmt(limitPrice)}`, '#4da6ff');
      setAmount(''); setLimitPrice(''); onTradeComplete();
    } catch(e) { toast(e.message, '#f03e3e'); }
  };

  const setSLTP = async () => {
    if(!selPos){toast('Select a position','#f03e3e');return;}
    try {
      await apiFetch('PATCH', `/trades/positions/${selPos}/sltp`, { stop_loss: sl?parseFloat(sl):null, take_profit: tp?parseFloat(tp):null });
      toast('SL/TP updated','#4da6ff'); onTradeComplete();
    } catch(e) { toast(e.message,'#f03e3e'); }
  };

  const PairSelect = ({id,val,onChange}) => (
    <select className="inp" id={id} value={val} onChange={e=>onChange(e.target.value)}>
      {PAIRS.map(p=><option key={p} value={p}>{p.replace('USDT','/USDT')}</option>)}
    </select>
  );

  return (
    <div className="panel">
      <div className="panel-title"><i className="ti ti-currency-dollar"></i>Place Order</div>
      <div className="tabs">
        {[['market','Market'],['limit','Limit'],['sltp','SL / TP']].map(([id,label])=>(
          <button key={id} className={`tab-btn ${tab===id?'active':''}`} onClick={()=>setTab(id)}>{label}</button>
        ))}
      </div>

      {tab==='market' && (
        <>
          <div className="field"><label>Pair</label><PairSelect id="t-pair" val={pair} onChange={setPair}/></div>
          <div className="field"><label>Amount (USD)</label><input className="inp" type="number" placeholder="e.g. 500" value={amount} onChange={e=>setAmount(e.target.value)}/></div>
          <div className="field"><label>Market Price</label><input className="inp" readOnly value={livePrice?fmt(livePrice):'—'}/></div>
          <div className="btn-row">
            <button className="btn btn-buy" style={{flex:1}} onClick={()=>placeMarket('buy')}><i className="ti ti-arrow-up"></i>Buy</button>
            <button className="btn btn-sell" style={{flex:1}} onClick={()=>placeMarket('sell')}><i className="ti ti-arrow-down"></i>Sell</button>
          </div>
        </>
      )}

      {tab==='limit' && (
        <>
          <div className="field"><label>Pair</label><PairSelect id="l-pair" val={pair} onChange={setPair}/></div>
          <div className="field"><label>Amount (USD)</label><input className="inp" type="number" placeholder="500" value={amount} onChange={e=>setAmount(e.target.value)}/></div>
          <div className="field"><label>Limit Price ($)</label><input className="inp" type="number" placeholder="Target price" value={limitPrice} onChange={e=>setLimitPrice(e.target.value)}/></div>
          <div className="field"><label>Side</label><select className="inp" value={side} onChange={e=>setSide(e.target.value)}><option value="buy">Buy</option><option value="sell">Sell</option></select></div>
          <button className="btn btn-accent btn-full" onClick={placeLimit}><i className="ti ti-clock"></i>Place Limit Order</button>
        </>
      )}

      {tab==='sltp' && (
        <>
          <div className="field"><label>Position</label>
            <select className="inp" value={selPos} onChange={e=>setSelPos(e.target.value)}>
              <option value="">Select…</option>
              {(account?.positions||[]).map(p=><option key={p.id} value={p.id}>{p.pair} ({fmtQ(p.qty)})</option>)}
            </select>
          </div>
          <div className="field"><label>Stop-Loss ($)</label><input className="inp" type="number" placeholder="e.g. 95000" value={sl} onChange={e=>setSl(e.target.value)}/></div>
          <div className="field"><label>Take-Profit ($)</label><input className="inp" type="number" placeholder="e.g. 110000" value={tp} onChange={e=>setTp(e.target.value)}/></div>
          <button className="btn btn-accent btn-full" onClick={setSLTP}><i className="ti ti-target"></i>Set SL / TP</button>
        </>
      )}
    </div>
  );
}

// ── Positions / History / Alerts / Patterns ───────────
function BottomPanel({ account, livePrices, alerts, onRefresh, toast }) {
  const [tab, setTab] = useState('positions');

  const closePosition = async (id) => {
    try {
      const d = await apiFetch('POST', `/trades/positions/${id}/close`);
      toast(`Closed @ ${fmt(d.price)} | P&L: ${d.pnl>=0?'+':''}${fmt(d.pnl)}`, d.pnl>=0?'#00c48c':'#f03e3e');
      onRefresh();
    } catch(e) { toast(e.message,'#f03e3e'); }
  };

  const removeAlert = async (id) => {
    await apiFetch('DELETE', `/account/alerts/${id}`).catch(()=>{});
    onRefresh();
  };

  const positions = account?.positions || [];
  const history   = account?.history   || [];

  const patterns = account?.candles ? detectPatterns(account.candles) : [];

  return (
    <div className="panel panel-grow">
      <div className="tabs">
        {[['positions','Positions'],['history','History'],['alerts','Alerts'],['patterns','Patterns']].map(([id,label])=>(
          <button key={id} className={`tab-btn ${tab===id?'active':''}`} onClick={()=>setTab(id)}>{label}</button>
        ))}
      </div>
      <div className="tab-content">

        {tab==='positions' && (
          positions.length===0 ? <div className="empty">No open positions.</div> :
          <table className="data-table">
            <thead><tr><th>Pair</th><th>Qty</th><th>Entry</th><th>Now</th><th>P&L</th><th></th></tr></thead>
            <tbody>
              {positions.map(p=>{
                const price=livePrices[p.pair]||p.entry_price;
                const pnl=(price-p.entry_price)*p.qty;
                return <tr key={p.id}>
                  <td><b>{p.pair.replace('USDT','')}</b></td>
                  <td>{fmtQ(p.qty)}</td>
                  <td>{fmt(p.entry_price)}</td>
                  <td className="ac">{fmt(price)}</td>
                  <td className={pnl>=0?'up':'dn'}>{pnl>=0?'+':''}{fmt(pnl)}</td>
                  <td><button className="btn btn-sell btn-sm" onClick={()=>closePosition(p.id)}>Close</button></td>
                </tr>;
              })}
            </tbody>
          </table>
        )}

        {tab==='history' && (
          history.length===0 ? <div className="empty">No trades yet.</div> :
          <table className="data-table">
            <thead><tr><th>Time</th><th>Pair</th><th>Side</th><th>Price</th><th>P&L</th></tr></thead>
            <tbody>
              {history.slice(0,30).map((h,i)=>(
                <tr key={i}>
                  <td className="muted">{new Date(h.executed_at||h.time).toLocaleTimeString()}</td>
                  <td>{h.pair.replace('USDT','')}</td>
                  <td className={h.side.includes('BUY')?'up':'dn'}>{h.side}</td>
                  <td>{fmt(h.price)}</td>
                  <td className={h.pnl==null?'muted':h.pnl>=0?'up':'dn'}>{h.pnl==null?'—':(h.pnl>=0?'+':'')+fmt(h.pnl)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab==='alerts' && (
          <>
            <AlertForm onAdd={onRefresh} toast={toast}/>
            {(alerts||[]).length===0 ? <div className="empty">No alerts set.</div> :
              (alerts||[]).map(a=>(
                <div key={a.id} className={`alert-item ${a.triggered?'triggered':''}`}>
                  <span>🔔</span>
                  <span>{a.pair?.replace('USDT','')}</span>
                  <span className={a.direction==='above'?'up':'dn'}>{a.direction==='above'?'↑':'↓'} {fmt(a.price)}</span>
                  <span className="muted" style={{fontSize:9,marginLeft:'auto'}}>{a.triggered?'✓ Triggered':'Watching'}</span>
                  <button className="del-btn" onClick={()=>removeAlert(a.id)}>✕</button>
                </div>
              ))
            }
          </>
        )}

        {tab==='patterns' && <PatternsList />}

      </div>
    </div>
  );
}

function AlertForm({ onAdd, toast }) {
  const [dir, setDir]   = useState('above');
  const [price, setPrice] = useState('');
  const [pair, setPair] = useState('BTCUSDT');

  const add = async () => {
    if(!price)return;
    try {
      await apiFetch('POST', '/account/alerts', { pair, direction: dir, price: parseFloat(price) });
      setPrice(''); onAdd();
      toast(`Alert set: ${dir==='above'?'↑':'↓'} ${fmt(price)}`,'#00c48c');
    } catch(e) { toast(e.message,'#f03e3e'); }
  };

  return (
    <div style={{display:'flex',gap:6,marginBottom:10,flexWrap:'wrap'}}>
      <select className="inp" value={pair} onChange={e=>setPair(e.target.value)} style={{flex:1}}>
        {['BTCUSDT','ETHUSDT','SOLUSDT','BNBUSDT','XRPUSDT'].map(p=><option key={p} value={p}>{p.replace('USDT','/USDT')}</option>)}
      </select>
      <select className="inp" value={dir} onChange={e=>setDir(e.target.value)} style={{flex:1}}>
        <option value="above">Crosses above ↑</option>
        <option value="below">Crosses below ↓</option>
      </select>
      <input className="inp" type="number" placeholder="Price" value={price} onChange={e=>setPrice(e.target.value)} style={{width:90,flex:'none'}}/>
      <button className="btn btn-buy btn-sm" onClick={add}>+ Add</button>
    </div>
  );
}

function PatternsList() {
  // Patterns are detected client-side from the last fetched candles
  // The parent passes candles down; for simplicity we show a static message
  return <div className="empty" style={{paddingTop:8}}>Patterns are detected from the chart view. Open Dashboard to see live patterns.</div>;
}

// ── Dashboard ─────────────────────────────────────────
function Dashboard({ user, account, setAccount, livePrices, setLivePrices, toast }) {
  const [loading, setLoading] = useState(false);

  const loadAccount = useCallback(async () => {
    try {
      const data = await apiFetch('GET', '/account');
      setAccount(data);
    } catch {}
  }, [setAccount]);

  useEffect(() => { loadAccount(); }, [loadAccount]);
  useEffect(() => {
    const t = setInterval(async () => {
      try {
        const r = await fetch('https://api.binance.com/api/v3/ticker/price');
        const all = await r.json();
        const prices = {};
        all.forEach(p => prices[p.symbol] = parseFloat(p.price));
        setLivePrices(prices);
        // Check limit orders
        if (account?.orders?.length) {
          await apiFetch('POST', '/trades/check-orders', { prices }).catch(()=>{});
          loadAccount();
        }
      } catch {}
    }, 5000);
    return () => clearInterval(t);
  }, [account?.orders?.length, loadAccount]);

  const acc = account?.account;
  const positions = account?.positions || [];
  const posVal = positions.reduce((s,p)=>{ const price=livePrices[p.pair]||p.entry_price; return s+p.qty*(price-p.entry_price); }, 0);
  const posBook = positions.reduce((s,p)=>s+p.qty*p.entry_price, 0);
  const portValue = acc ? acc.balance + posBook + posVal : 0;
  const pnl = acc ? portValue - acc.start_balance : 0;
  const pnlPct = acc?.start_balance ? (pnl/acc.start_balance*100).toFixed(2) : '0.00';

  return (
    <div className="view active" id="view-dashboard">
      <div className="kpi-bar">
        <div className="kpi">
          <div className="kpi-icon" style={{background:'rgba(77,166,255,.1)'}}><i className="ti ti-currency-dollar" style={{color:'var(--accent)'}}></i></div>
          <div><div className="kpi-label">Cash Balance</div><div className="kpi-val ac">{acc?fmt(acc.balance):'—'}</div><div className="kpi-sub">Available</div></div>
        </div>
        <div className="kpi">
          <div className="kpi-icon"><i className="ti ti-chart-area"></i></div>
          <div><div className="kpi-label">Portfolio Value</div><div className="kpi-val">{fmt(portValue)}</div><div className="kpi-sub">{positions.length} position{positions.length!==1?'s':''}</div></div>
        </div>
        <div className="kpi">
          <div className="kpi-icon" style={{background:pnl>=0?'rgba(0,196,140,.08)':'rgba(240,62,62,.08)'}}><i className={`ti ti-trending-${pnl>=0?'up':'down'}`} style={{color:pnl>=0?'var(--up)':'var(--dn)'}}></i></div>
          <div><div className="kpi-label">Total P&L</div><div className={`kpi-val ${pnl>=0?'up':'dn'}`}>{pnl>=0?'+':''}{fmt(pnl)}</div><div className="kpi-sub">{pnl>=0?'+':''}{pnlPct}% all time</div></div>
        </div>
      </div>
      <div className="dash-grid">
        <LiveChart positions={positions} alerts={account?.alerts||[]} livePrices={livePrices}/>
        <div className="right-col">
          <OrderPanel account={account} livePrices={livePrices} onTradeComplete={loadAccount} toast={toast}/>
          <BottomPanel account={{...account?.account, positions, history:[], candles:[]}} livePrices={livePrices} alerts={account?.alerts||[]} onRefresh={loadAccount} toast={toast}/>
        </div>
      </div>
    </div>
  );
}

// ── Screener View ─────────────────────────────────────
function ScreenerView() {
  const [rows, setRows]         = useState([]);
  const [loading, setLoading]   = useState(false);
  const [lastRefresh, setLast]  = useState(null);
  const [filters, setFilters]   = useState({ minRsi:'',maxRsi:'',minChange:'',maxChange:'',minVolumeSurge:'',macdSignal:'',bbSqueeze:'',maCrossover:'' });
  const [sort, setSort]         = useState({ by:'volume24h', dir:'desc' });
  const setF = (k,v) => setFilters(f=>({...f,[k]:v}));

  const load = async () => {
    setLoading(true);
    const p = new URLSearchParams({ sortBy:sort.by, sortDir:sort.dir, limit:50 });
    Object.entries(filters).forEach(([k,v])=>{ if(v) p.set(k,v); });
    try {
      const d = await apiFetch('GET', `/screener?${p}`);
      setRows(d.rows||[]); setLast(d.lastRefresh);
    } catch {}
    setLoading(false);
  };

  useEffect(()=>{ load(); }, []);
  useEffect(()=>{ const t=setInterval(load,3*60*1000); return()=>clearInterval(t); },[]);

  const handleSort = col => setSort(s=>({ by:col, dir:s.by===col&&s.dir==='desc'?'asc':'desc' }));
  const rsiColor   = rsi => !rsi?'':rsi<30?'up':rsi>70?'dn':'';
  const fmtM       = v => v>=1e9?(v/1e9).toFixed(1)+'B':v>=1e6?(v/1e6).toFixed(1)+'M':v.toLocaleString();
  const maBadge    = m => { const map={golden_cross:'⬆ Golden×',death_cross:'⬇ Death×',bullish:'↑ Bull',bearish:'↓ Bear'}; return map[m]||'—'; };
  const maColor    = m => m?.includes('cross')||m==='golden_cross'?m.includes('golden')?'up':'dn':m==='bullish'?'up':m==='bearish'?'dn':'';

  return (
    <div className="view" id="view-screener">
      <div className="view-scroll">
        <div className="section-title">Market Screener</div>
        <div className="section-sub">Filter {rows.length} pairs by technical indicators. Auto-refreshes every 3 minutes.</div>
        <div className="screener-filters">
          <div className="filter-group"><label>RSI range</label><div style={{display:'flex',gap:4}}><input className="inp" type="number" placeholder="Min" value={filters.minRsi} onChange={e=>setF('minRsi',e.target.value)} style={{width:60}}/><input className="inp" type="number" placeholder="Max" value={filters.maxRsi} onChange={e=>setF('maxRsi',e.target.value)} style={{width:60}}/></div></div>
          <div className="filter-group"><label>24h change %</label><div style={{display:'flex',gap:4}}><input className="inp" type="number" placeholder="Min" value={filters.minChange} onChange={e=>setF('minChange',e.target.value)} style={{width:60}}/><input className="inp" type="number" placeholder="Max" value={filters.maxChange} onChange={e=>setF('maxChange',e.target.value)} style={{width:60}}/></div></div>
          <div className="filter-group"><label>MACD signal</label><select className="inp" value={filters.macdSignal} onChange={e=>setF('macdSignal',e.target.value)}><option value="">All</option><option value="bullish">Bullish</option><option value="bearish">Bearish</option></select></div>
          <div className="filter-group"><label>MA crossover</label><select className="inp" value={filters.maCrossover} onChange={e=>setF('maCrossover',e.target.value)}><option value="">All</option><option value="golden_cross">Golden ×</option><option value="death_cross">Death ×</option><option value="bullish">Bullish</option><option value="bearish">Bearish</option></select></div>
          <div className="filter-group"><label>Vol surge ≥</label><input className="inp" type="number" placeholder="2×" value={filters.minVolumeSurge} onChange={e=>setF('minVolumeSurge',e.target.value)}/></div>
          <div className="filter-group"><label>BB squeeze</label><select className="inp" value={filters.bbSqueeze} onChange={e=>setF('bbSqueeze',e.target.value)}><option value="">All</option><option value="true">Squeeze only</option></select></div>
          <div className="filter-group" style={{display:'flex',alignItems:'flex-end',gap:6}}>
            <button className="btn btn-accent" style={{flex:1}} onClick={load}><i className="ti ti-filter"></i>Apply</button>
            <button className="btn btn-sm" onClick={()=>{setFilters({minRsi:'',maxRsi:'',minChange:'',maxChange:'',minVolumeSurge:'',macdSignal:'',bbSqueeze:'',maCrossover:''});load();}}><i className="ti ti-refresh"></i></button>
          </div>
        </div>
        <div style={{display:'flex',justifyContent:'space-between',fontSize:10,color:'var(--text2)',marginBottom:6}}>
          <span>{rows.length} pairs {loading&&'· Refreshing…'}</span>
          {lastRefresh&&<span>Updated {new Date(lastRefresh).toLocaleTimeString()}</span>}
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr>
              {[['symbol','Pair'],['price','Price'],['change24h','24h %'],['volume24h','Volume'],['rsi','RSI'],['macdHist','MACD'],['bbBandwidth','BB Width'],['volumeSurge','Vol ×'],['maCrossover','MA Signal']].map(([col,label])=>(
                <th key={col} onClick={()=>handleSort(col)}>{label} {sort.by===col?(sort.dir==='asc'?'↑':'↓'):'⇅'}</th>
              ))}
            </tr></thead>
            <tbody>
              {rows.map(r=>(
                <tr key={r.symbol}>
                  <td><b>{r.symbol.replace('USDT','')}</b><span style={{color:'var(--text3)'}}>/USDT</span></td>
                  <td>${r.price<1?r.price.toFixed(4):r.price.toFixed(2)}</td>
                  <td className={r.change24h>=0?'up':'dn'}>{r.change24h>=0?'+':''}{r.change24h}%</td>
                  <td className="muted">{fmtM(r.volume24h)}</td>
                  <td className={rsiColor(r.rsi)}>{r.rsi??'—'}</td>
                  <td className={r.macd?.hist>=0?'up':'dn'}>{r.macd?.hist?.toFixed(2)??'—'}</td>
                  <td>{r.bb?.squeeze?<span className="up" style={{color:'#f59e0b'}}>⚡{r.bb.bandwidth}%</span>:`${r.bb?.bandwidth??'—'}%`}</td>
                  <td className={r.volumeSurge>=3?'':''} style={{color:r.volumeSurge>=3?'#fb923c':'var(--text2)'}}>{r.volumeSurge}×</td>
                  <td className={maColor(r.maCrossover)}>{maBadge(r.maCrossover)}</td>
                </tr>
              ))}
              {!rows.length&&!loading&&<tr><td colSpan={9} className="empty" style={{padding:20}}>No results. Try adjusting filters.</td></tr>}
              {!rows.length&&loading&&<tr><td colSpan={9} className="empty" style={{padding:20}}>Loading screener…</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ── Signals View ──────────────────────────────────────
function SignalsView() {
  const [signals, setSignals] = useState([]);
  const [filterType, setFilterType] = useState('');
  const [filterDir, setFilterDir]   = useState('');

  const load = async () => {
    const p = new URLSearchParams({ limit:50 });
    if(filterType) p.set('type',filterType);
    if(filterDir)  p.set('direction',filterDir);
    try { const d = await apiFetch('GET', `/signals?${p}`); setSignals(d.signals||[]); } catch {}
  };

  useEffect(()=>{ load(); }, [filterType,filterDir]);
  useEffect(()=>{ const t=setInterval(load,60*1000); return()=>clearInterval(t); },[filterType,filterDir]);

  const TYPES=[['','All types'],['golden_cross','Golden Cross'],['death_cross','Death Cross'],['rsi_oversold','RSI Oversold'],['rsi_overbought','RSI Overbought'],['macd_bullish','MACD Bullish'],['macd_bearish','MACD Bearish'],['bb_squeeze','BB Squeeze'],['breakout_up','Breakout Up'],['volume_surge','Volume Surge']];
  const ICONS={golden_cross:'⬆',death_cross:'⬇',rsi_oversold:'📉',rsi_overbought:'📈',macd_bullish:'↑',macd_bearish:'↓',bb_squeeze:'⚡',breakout_up:'🚀',volume_surge:'🔊'};

  return (
    <div className="view" id="view-signals">
      <div className="view-scroll">
        <div className="section-title">Trading Signals</div>
        <div className="section-sub">Algorithmic signals across 28+ pairs.</div>
        <div className="warn-box">⚠️ Signals are algorithmic indicators only — not financial advice. Always do your own research.</div>
        <div style={{display:'flex',gap:8,marginBottom:14,flexWrap:'wrap'}}>
          <select className="inp" style={{width:'auto'}} value={filterType} onChange={e=>setFilterType(e.target.value)}>{TYPES.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>
          <select className="inp" style={{width:'auto'}} value={filterDir} onChange={e=>setFilterDir(e.target.value)}><option value="">All directions</option><option value="bullish">Bullish</option><option value="bearish">Bearish</option><option value="neutral">Neutral</option></select>
          <button className="btn btn-accent btn-sm" style={{marginLeft:'auto'}} onClick={load}><i className="ti ti-refresh"></i>Refresh</button>
        </div>
        {!signals.length && <div className="empty" style={{padding:'30px 0'}}>No signals yet. The engine scans every 5 minutes.</div>}
        {signals.map(s=>(
          <div key={s.id} className={`signal-card ${s.direction==='bullish'?'bull':s.direction==='bearish'?'bear':'neut'}`}>
            <div className="signal-title"><span>{ICONS[s.type]||'•'}</span><span>{s.title}</span><span style={{marginLeft:'auto',fontSize:10,opacity:.7}}>{'★'.repeat(s.strength||1)+'☆'.repeat(3-(s.strength||1))}</span></div>
            <div className="signal-desc">{s.description}</div>
            <div className="signal-meta">@ {fmt(s.price)} · {new Date(s.created_at).toLocaleTimeString()}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Watchlist View ────────────────────────────────────
function WatchlistView({ livePrices }) {
  const [watchlist, setWatchlist] = useState([]);
  const [newSym, setNewSym]       = useState('BTCUSDT');

  const PAIRS = ['BTCUSDT','ETHUSDT','SOLUSDT','BNBUSDT','XRPUSDT','ADAUSDT','DOGEUSDT','AVAXUSDT','DOTUSDT','LINKUSDT','MATICUSDT','LTCUSDT'];

  const load = async () => {
    try { const d = await apiFetch('GET','/watchlist'); setWatchlist(d.watchlist||[]); } catch {}
  };

  useEffect(()=>{ load(); const t=setInterval(load,10*1000); return()=>clearInterval(t); },[]);

  const add = async () => {
    try { await apiFetch('POST','/watchlist',{symbol:newSym}); load(); } catch {}
  };

  const remove = async (sym) => {
    try { await apiFetch('DELETE',`/watchlist/${sym}`); setWatchlist(wl=>wl.filter(w=>w.symbol!==sym)); } catch {}
  };

  return (
    <div className="view" id="view-watchlist">
      <div className="view-scroll">
        <div className="section-title">Watchlist</div>
        <div className="section-sub">Track your favourite pairs with live prices.</div>
        <div style={{display:'flex',gap:8,marginBottom:16}}>
          <select className="inp" value={newSym} onChange={e=>setNewSym(e.target.value)}>
            {PAIRS.map(p=><option key={p} value={p}>{p.replace('USDT','/USDT')}</option>)}
          </select>
          <button className="btn btn-accent" onClick={add}><i className="ti ti-plus"></i>Add</button>
        </div>
        {!watchlist.length && <div className="empty">Your watchlist is empty.</div>}
        {watchlist.map(item=>{
          const price = livePrices[item.symbol];
          return (
            <div key={item.symbol} className="wl-item">
              <div className="wl-sym">{item.symbol.replace('USDT','')}<span className="muted" style={{fontWeight:'normal'}}>/USDT</span></div>
              <div className="wl-price ac">{price?fmt(price):'…'}</div>
              <div className="wl-bar" style={{background:'var(--up)',marginLeft:4}}></div>
              <button className="del-btn" onClick={()=>remove(item.symbol)}>✕</button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Leaderboard View ──────────────────────────────────
function LeaderboardView() {
  const [data, setData] = useState([]);

  useEffect(()=>{
    apiFetch('GET','/leaderboard').then(d=>setData(d.leaderboard||[])).catch(()=>{});
  },[]);

  const medals=['🥇','🥈','🥉'];

  return (
    <div className="view" id="view-leaderboard">
      <div className="view-scroll">
        <div className="section-title">Leaderboard</div>
        <div className="section-sub">Top paper traders ranked by total P&L.</div>
        <div style={{background:'var(--bg2)',border:'1px solid var(--border)',borderRadius:'var(--r)',overflow:'hidden'}}>
          <div className="lb-row lb-head" style={{borderBottom:'1px solid var(--border2)'}}><span>#</span><span>Trader</span><span>Balance</span><span>Trades</span><span>P&L</span></div>
          {!data.length&&<div className="empty" style={{padding:20}}>No traders yet.</div>}
          {data.map((u,i)=>{
            const pnl=parseFloat(u.total_pnl||0);
            return <div key={u.id} className="lb-row">
              <span>{medals[i]||i+1}</span>
              <span className="bold">{u.username}</span>
              <span className="ac">{fmt(u.balance)}</span>
              <span className="muted">{u.total_trades}</span>
              <span className={pnl>=0?'up':'dn'}>{pnl>=0?'+':''}{fmt(pnl)}</span>
            </div>;
          })}
        </div>
      </div>
    </div>
  );
}

// ── Main App ──────────────────────────────────────────
function App() {
  const [user,       setUser]       = useState(() => { try { return JSON.parse(localStorage.getItem('svm_user')); } catch { return null; } });
  const [activeView, setActiveView] = useState('dashboard');
  const [account,    setAccount]    = useState(null);
  const [livePrices, setLivePrices] = useState({});
  const [wsConnected, setWsConnected] = useState(false);
  const [toast,      setToast]      = useState(null);

  const showToast = (message, color='#00c48c') => {
    setToast({ message, color, key: Date.now() });
  };

  // WebSocket connection
  useEffect(() => {
    if (!user) return;
    let ws;
    const connect = () => {
      ws = new WebSocket(WS_URL);
      ws.onopen  = () => { setWsConnected(true); ws.send(JSON.stringify({ type:'subscribe', channels:['BTCUSDT@ticker','ETHUSDT@ticker','SOLUSDT@ticker','BNBUSDT@ticker'] })); };
      ws.onclose = () => { setWsConnected(false); setTimeout(connect, 3000); };
      ws.onmessage = (e) => {
        try {
          const { data } = JSON.parse(e.data);
          if (data?.symbol && data?.price) {
            setLivePrices(prev => ({ ...prev, [data.symbol]: data.price }));
          }
        } catch {}
      };
    };
    connect();
    return () => ws?.close();
  }, [user]);

  const handleLogin = (u) => { setUser(u); setActiveView('dashboard'); };
  const handleLogout = async () => {
    try { await apiFetch('POST','/auth/logout'); } catch {}
    localStorage.removeItem('svm_token');
    localStorage.removeItem('svm_user');
    setUser(null); setAccount(null);
  };

  const NAV = [
    { id:'dashboard',   label:'Dashboard',   icon:'ti-layout-dashboard' },
    { id:'screener',    label:'Screener',     icon:'ti-chart-bar' },
    { id:'signals',     label:'Signals',      icon:'ti-bolt' },
    null,
    { id:'watchlist',   label:'Watchlist',    icon:'ti-star' },
    { id:'leaderboard', label:'Leaderboard',  icon:'ti-trophy' },
  ];

  if (!user) return <AuthPage onLogin={handleLogin}/>;

  return (
    <div className="app-shell">
      {/* Sidebar */}
      <div className="sidebar">
        <div className="logo">
          <div className="logo-icon"><i className="ti ti-trending-up"></i></div>
          <div><div className="logo-name">SmartView</div><div className="logo-sub">Markets</div></div>
        </div>
        <div className="sidebar-nav">
          {NAV.map((item, i) =>
            item===null
              ? <div key={i} className="nav-sep"/>
              : <a key={item.id} className={`nav-item ${activeView===item.id?'active':''}`} onClick={()=>setActiveView(item.id)}>
                  <i className={`ti ${item.icon}`}></i>{item.label}
                </a>
          )}
        </div>
        <div className="sidebar-bottom">
          <div className={`ws-badge ${wsConnected?'live':'offline'}`}>
            <i className={`ti ti-wifi${wsConnected?'':'-off'}`} style={{fontSize:12}}></i>
            {wsConnected?'Live connected':'Connecting…'}
          </div>
          <div className="user-chip">
            <div className="user-avatar">{user.username?.charAt(0).toUpperCase()||'U'}</div>
            <div><div className="user-name">{user.username||'Trader'}</div><div className="user-email">{user.email}</div></div>
            <button className="logout-btn" onClick={handleLogout} title="Logout"><i className="ti ti-logout"></i></button>
          </div>
        </div>
      </div>

      {/* Main */}
      <div className="main-area">
        {activeView==='dashboard'   && <Dashboard user={user} account={account} setAccount={setAccount} livePrices={livePrices} setLivePrices={setLivePrices} toast={showToast}/>}
        {activeView==='screener'    && <ScreenerView/>}
        {activeView==='signals'     && <SignalsView/>}
        {activeView==='watchlist'   && <WatchlistView livePrices={livePrices}/>}
        {activeView==='leaderboard' && <LeaderboardView/>}
      </div>

      {/* Toast */}
      {toast && <Toast key={toast.key} message={toast.message} color={toast.color} onDone={()=>setToast(null)}/>}
    </div>
  );
}

// ── Mount ─────────────────────────────────────────────
const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<App/>);
