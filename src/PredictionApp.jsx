import React, { useEffect, useState } from 'react'
import { ArrowDownLeft, ArrowRight, ArrowUpRight, BarChart3, Check, CheckCircle2, ChevronRight, CircleHelp, Clock3, LayoutDashboard, LogOut, Menu, MessageCircle, Newspaper, Plus, Search, ShieldCheck, Target, UserRound, Wallet, X } from 'lucide-react'
import './prediction.css'
import { TERMS_VERSION } from '../shared/policies.js'
import { MARKET_CATEGORIES } from '../shared/market-categories.js'
import BrandMark from './BrandMark.jsx'
import { categoryIcons } from './categoryIcons.jsx'
import NewsSpotlight, { RelatedNews } from './NewsSpotlight.jsx'

const navigation = [
  ['overview','Dashboard',LayoutDashboard], ['markets','Prediction markets',BarChart3],
  ['news','Live news',Newspaper],
  ['portfolio','My predictions',Target], ['wallet','Naira wallet',Wallet],
  ['community','Community',MessageCircle], ['profile','Profile',UserRound],
  ['guide','How it works',CircleHelp],
]
const categories = ['All',...MARKET_CATEGORIES]
const money = kobo => new Intl.NumberFormat('en-NG', { style:'currency', currency:'NGN', maximumFractionDigits: Number(kobo) % 100 ? 2 : 0 }).format(Number(kobo || 0) / 100)
const date = value => new Intl.DateTimeFormat('en-NG', { day:'numeric', month:'short', year:'numeric' }).format(new Date(value))
const isOpen = market => market.status === 'OPEN' && new Date(market.closes_at).getTime() > Date.now()
function currentPage() {
  const page = location.hash.replace(/^#\/?/, '')
  return navigation.some(([id]) => id === page) ? page : 'overview'
}
let activeAccountMode = 'DEMO'
async function api(path, options = {}) {
  const response = await fetch(path, { credentials:'include', ...options, headers:{'Content-Type':'application/json', ...(path.startsWith('/api/predictions/') ? {'X-Account-Mode':activeAccountMode} : {}), ...options.headers} })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || 'Something went wrong. Please try again.')
  return data
}
const post = (path, body, key) => api(path, { method:'POST', body:JSON.stringify(body), headers: key ? {'X-Prediction-Admin-Key':key} : {} })

export default function PredictionApp() {
  const [mode,setMode] = useState('DEMO')
  const [account,setAccount] = useState(null)
  const [switching,setSwitching] = useState(false)
  const [page,setPage] = useState(currentPage)
  const [user,setUser] = useState(null)
  const [markets,setMarkets] = useState([])
  const [wallet,setWallet] = useState(null)
  const [canManage,setCanManage] = useState(false)
  const [loading,setLoading] = useState(true)
  const [error,setError] = useState('')
  const [notice,setNotice] = useState('')
  const [mobile,setMobile] = useState(false)
  const [selected,setSelected] = useState(null)
  const [choice,setChoice] = useState(null)
  const [busy,setBusy] = useState(false)
  const [category,setCategory] = useState(()=> {
    const requested = new URLSearchParams(location.search).get('category')
    return categories.includes(requested) ? requested : 'All'
  })
  const [search,setSearch] = useState('')
  const [focusedMarket,setFocusedMarket] = useState(()=> {
    const id = new URLSearchParams(location.search).get('market')
    return id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : null
  })
  function clearFocusedMarket() {
    setFocusedMarket(null)
    const url = new URL(location.href)
    url.searchParams.delete('market')
    history.replaceState(null, '', url)
  }
  const [statusFilter,setStatusFilter] = useState('Open')
  async function refresh() {
    const requestedMode = activeAccountMode
    const [m,w] = await Promise.all([api('/api/predictions/markets'),api('/api/predictions/wallet')])
    if (requestedMode !== activeAccountMode) return
    setMarkets(m.markets); setCanManage(m.canManage); setWallet(w)
  }
  useEffect(() => {
    let active = true
    async function load() {
      try {
        const me = await api('/api/auth/me')
        if (!active) return
        setUser(me.user)
        if (me.user.termsAccepted) {
          await refresh()
          const status = await api('/api/accounts/status')
          if (!active) return
          setAccount(status)
          const reference = new URLSearchParams(location.search).get('reference')
          if (reference) {
            const result = await post('/api/accounts/deposits/' + encodeURIComponent(reference) + '/confirm', {})
            history.replaceState(null, '', '/dashboard.html#/wallet')
            setNotice(result.status === 'CREDITED' ? 'Deposit confirmed.' : 'Payment is still pending.')
            if (status.account) {
              activeAccountMode = 'REAL'; setMode('REAL'); await refresh()
            }
          }
        }
      } catch (err) {
        if (active && /sign in|session/i.test(err.message)) location.replace('/login.html?next=' + encodeURIComponent('/dashboard.html' + location.search + location.hash))
        else if (active) setError(err.message)
      } finally { if (active) setLoading(false) }
    }
    load()
    return () => { active = false }
  }, [])
  useEffect(() => {
    const sync = () => setPage(currentPage())
    window.addEventListener('hashchange',sync)
    window.addEventListener('popstate',sync)
    return () => { window.removeEventListener('hashchange',sync); window.removeEventListener('popstate',sync) }
  }, [])
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(''),4000); return () => clearTimeout(timer) }, [notice])
  useEffect(() => {
    const key = e => { if (e.key === 'Escape') { setSelected(null); setMobile(false) } }
    window.addEventListener('keydown',key); return () => window.removeEventListener('keydown',key)
  }, [])
  async function switchMode(next) {
    if (next === mode || switching) return
    setSwitching(true); setError(''); setSelected(null)
    try {
      const status = await api('/api/accounts/status')
      setAccount(status)
      activeAccountMode = next; setMode(next); setWallet(null); setMarkets([])
      if (next === 'DEMO' || status.account) await refresh()
      navigate('overview')
    } catch (err) { setError(err.message) } finally { setSwitching(false) }
  }
  async function refreshAccount() {
    const status = await api('/api/accounts/status')
    setAccount(status)
    if (activeAccountMode === 'REAL' && status.account) await refresh()
  }
  function navigate(id) { setPage(id); location.hash = '/' + id; setMobile(false); window.scrollTo({top:0,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'}) }
  function openBet(m, optionId = null) { setSelected(m); setChoice(optionId); setError('') }
  async function placeBet() {
    if (!selected || choice === null || busy) return
    setBusy(true); setError('')
    try {
      await post('/api/predictions/markets/' + selected.id + '/bets', selected.market_type === 'CUSTOM' ? {optionId:choice} : {choice})
      setSelected(null); await refresh(); setNotice(mode === 'DEMO' ? 'Prediction recorded using demo credit.' : 'Real-money prediction recorded.')
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  async function logout() {
    try { await post('/api/auth/logout',{}); location.assign('/login.html') } catch (err) { setNotice(err.message) }
  }
  async function saveProfile(values) {
    const data = await api('/api/profile',{method:'PATCH',body:JSON.stringify(values)})
    setUser(previous => ({...previous,...data.user})); setNotice('Profile saved.')
  }
  const openMarkets = markets.filter(isOpen)
  const canTransact = mode === 'DEMO' || Boolean(account?.enabled && account.locationAllowed &&
    account.account?.status === 'APPROVED' && new Date(account.account.verification_expires_at) > new Date() &&
    !account.account.excluded_permanently && !(new Date(account.account.excluded_until || 0) > new Date()))
  const visible = markets.filter(m => (!focusedMarket || m.id === focusedMarket) && (statusFilter === 'All' || (statusFilter === 'Open' ? isOpen(m) : !isOpen(m))) && (category === 'All' || m.category === category) && m.title.toLowerCase().includes(search.toLowerCase()))
  if (loading) return <div className="app-loading" role="status">Loading your dashboard…</div>
  if (user && !user.termsAccepted) return <div className="consent-screen"><section className="bet-dialog">
    <div className="eyebrow-pred">ACCOUNT UPDATE</div><h1>Review the terms</h1>
    <p>Read the <a href="/terms.html" target="_blank" rel="noreferrer">Terms & Conditions</a> and <a href="/privacy.html" target="_blank" rel="noreferrer">Privacy Notice</a> before continuing.</p>
    <button className="primary-pred full" disabled={busy} onClick={async () => {
      setBusy(true)
      try { await post('/api/auth/accept-terms',{accepted:true,version:TERMS_VERSION}); setUser(u=>({...u,termsAccepted:true})); await refresh(); setAccount(await api('/api/accounts/status')) }
      catch (err) { setError(err.message) } finally { setBusy(false) }
    }}>Accept terms and continue</button>
    <button className="outline-pred full" onClick={async()=>{try { await post('/api/accounts/exclude',{period:'24H'}); setError('Your real account is excluded for at least 24 hours.') } catch(err) { setError(err.message) } }}>Pause real-money activity for 24 hours</button>
    <button className="outline-pred full" onClick={logout}>Sign out</button>
    {error && <p role="alert">{error}</p>}
  </section></div>
  return <div className="prediction-app">
    {mobile && <button className="nav-overlay" aria-label="Close navigation" onClick={() => setMobile(false)}/>}
    <aside className={'pred-sidebar ' + (mobile ? 'is-open' : '')}>
      <button className="pred-brand" onClick={() => navigate('overview')}><BrandMark/><span>Kawfee <span className="brand-accent">Odds</span><small>Prediction platform</small></span></button>
      <div className="nav-label">WORKSPACE</div>
      <nav aria-label="Main navigation">{navigation.map(([id,label,Icon]) => <button key={id} className={page === id ? 'nav-selected' : ''} aria-current={page === id ? 'page' : undefined} onClick={() => navigate(id)}><Icon size={19}/>{label}</button>)}</nav>
      <a className="workspace-help" href="/help.html">Help & policies <ArrowUpRight size={15}/></a>
      <div className="sidebar-account"><span className="avatar">{(user?.name || 'M').slice(0,1).toUpperCase()}</span><button onClick={() => navigate('profile')}><strong>{user?.name || 'Member'}</strong><small>Account settings</small></button><button aria-label="Sign out" onClick={logout}><LogOut size={17}/></button></div>
    </aside>
    <div className="pred-main">
      <header className="pred-header"><button className="mobile-toggle" onClick={() => setMobile(true)} aria-label="Open navigation"><Menu size={22}/></button><span className="breadcrumb">Workspace <ChevronRight size={15}/> <strong>{navigation.find(([id]) => id === page)?.[1]}</strong></span><div className="mode-switch" aria-label="Account mode">{['DEMO','REAL'].map(m => <button key={m} disabled={switching || busy} aria-pressed={mode === m} className={mode === m ? 'active' : ''} onClick={() => switchMode(m)}>{m === 'DEMO' ? 'Demo' : 'Real money'}</button>)}</div><button className="balance-pill" onClick={() => navigate('wallet')}><Wallet size={17}/><span>{money(wallet?.balanceKobo)}</span><small>{mode === 'DEMO' ? 'Demo' : 'Real'}</small></button></header>
      <main className="pred-content">
        <div className="demo-notice"><ShieldCheck size={16}/> {mode === 'DEMO' ? 'Demo mode · Credits have no cash value.' : 'Real money mode · Stakes use your verified cash balance.'}</div>
        {mode === 'REAL' && account?.enabled && !account.locationAllowed && <div className="error-banner">A verified location in an authorized jurisdiction is required for deposits and predictions.</div>}
        {mode === 'REAL' && !canTransact && <div className="error-banner">Real-money activity is unavailable. Your wallet history remains accessible.</div>}
        {mode === 'REAL' && (account?.account?.excluded_permanently || new Date(account?.account?.excluded_until || 0) > new Date()) && <div className="error-banner">Your real account is self-excluded.</div>}
        {error && <div className="error-banner" role="alert">{error}<button onClick={() => {setError(''); refresh().catch(e => setError(e.message))}}>Retry</button></div>}
        {mode === 'REAL' && !account?.account && page !== 'news' ? <RealAccount account={account} onRefresh={refreshAccount}/> : <div className="page-transition" key={page + mode}>
        {page === 'overview' && <>
          {mode === 'REAL' && account?.account?.status !== 'APPROVED' && <RealAccount account={account} onRefresh={refreshAccount}/>}
          <div className="pred-heading"><div><div className="eyebrow-pred">YOUR DASHBOARD</div><h1>Welcome{user?.name ? ', ' + user.name.split(' ')[0] : ' back'}.</h1><p>Explore outcomes, track your predictions, and manage your balance.</p></div></div>
          <section className="pred-hero"><div><div className="hero-tag"><span/> PREDICTION MARKETS</div><h2>What do you think<br/>will happen?</h2><p>Compare outcomes and choose your prediction. Each entry uses ₦1,000 from your selected wallet.</p><button className="primary-pred" onClick={() => navigate('markets')}>Explore markets <ArrowRight size={17}/></button></div><div className="hero-photo" aria-hidden="true"/></section>
          <div className="summary-grid">
            <Summary icon={Wallet} label={mode === 'DEMO' ? 'Demo balance' : 'Cash balance'} value={money(wallet?.balanceKobo)} onClick={() => navigate('wallet')}/>
            <Summary icon={Target} label="Your predictions" value={wallet?.bets.length || 0} onClick={() => navigate('portfolio')}/>
            <Summary icon={BarChart3} label="Open markets" value={openMarkets.length} onClick={() => navigate('markets')}/>
          </div>
          <NewsSpotlight compact/>
          <SectionTitle title="Open markets" action={() => navigate('markets')}/>
          <div className="market-grid">{openMarkets.slice(0,3).map(m => <MarketCard key={m.id} market={m} onBet={openBet} disabled={!canTransact}/>)}</div>
          {!openMarkets.length && <Empty text="No open markets right now."/>}
        </>}
        {page === 'news' && <NewsSpotlight canManage={canManage} canSubmit/>}
        {page === 'markets' && <>
          <PageTitle eyebrow="EXPLORE" title="Prediction markets" text="Choose an outcome and review its resolution criteria before predicting."/>
          {focusedMarket && <div className="market-tools"><span>Showing the selected market</span><button className="outline-pred" onClick={clearFocusedMarket}>Show all markets</button></div>}
          <div className="market-tools"><label className="search-box"><Search size={18}/><input placeholder="Search markets" value={search} onChange={e => setSearch(e.target.value)}/></label><select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Market status"><option>Open</option><option>Closed</option><option>All</option></select></div>
          <div className="category-row" aria-label="Market categories">{categories.map(c => {
            const Icon=categoryIcons[c]
            return <button key={c} aria-pressed={category===c} className={category === c ? 'active' : ''} onClick={() => {setCategory(c); if (focusedMarket) clearFocusedMarket()}}>{Icon && <Icon size={14}/>} {c}</button>
          })}</div>
          <div className="market-grid">{visible.map(m => <MarketCard key={m.id} market={m} onBet={openBet} disabled={!canTransact}/>)}</div>
          {!visible.length && <Empty text="No markets match your filters."/>}
          {canManage && <MarketAdmin markets={markets} onRefresh={refresh} onNotice={setNotice}/>}
        </>}
        {page === 'portfolio' && <>
          <PageTitle eyebrow="YOUR ACTIVITY" title="My predictions" text="Track your choices and the result of each market."/>
          <BetList bets={wallet?.bets || []}/>
          {!wallet?.bets.length && <button className="primary-pred" onClick={() => navigate('markets')}>Explore markets <ArrowRight size={16}/></button>}
        </>}
        {page === 'wallet' && <>
          <PageTitle eyebrow="ACCOUNT BALANCE" title="Naira wallet" text={mode === 'DEMO' ? 'Your demo balance and transaction history.' : 'Your real-money balance and verified deposits.'}/>
          <div className="wallet-balance"><Wallet size={23}/><span>{mode === 'DEMO' ? 'Available demo balance' : 'Available cash balance'}</span><strong>{money(wallet?.balanceKobo)}</strong><small>{mode === 'DEMO' ? 'Demo credit has no cash value and cannot be transferred.' : 'Only confirmed deposits are credited here.'}</small></div>
          {mode === 'REAL' && <DepositPanel onRefresh={refresh} disabled={!canTransact}/>}
          <SectionTitle title="Transaction history"/>
          <div className="table-list">{wallet?.ledger.map(entry => <div className="list-row" key={entry.id}><span className="row-icon">{BigInt(entry.amount_kobo) < 0n ? <ArrowUpRight size={18}/> : <ArrowDownLeft size={18}/>}</span><span><strong>{({DEMO_CREDIT:'Demo credit',DEPOSIT:'Verified deposit',STAKE:'Prediction stake',PAYOUT:'Market payout',REFUND:'Stake refund'})[entry.kind]}</strong><small>{date(entry.created_at)}</small></span><b>{money(entry.amount_kobo)}</b></div>)}</div>
        </>}
        {page === 'profile' && <><Profile user={user} onSave={saveProfile}/><ResponsibleControls account={account?.account} onRefresh={refreshAccount}/></>}
        {page === 'community' && <Community onNotice={setNotice}/>}
        {page === 'guide' && <Guide onExplore={() => navigate('markets')}/>}
        </div>}
      </main>
    </div>
    {selected && <div className="pred-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busy) setSelected(null) }}>
      <section className="bet-dialog" role="dialog" aria-modal="true" aria-labelledby="bet-title">
        <button className="dialog-close" onClick={() => setSelected(null)} disabled={busy} aria-label="Close"><X size={20}/></button>
        <div className="eyebrow-pred">PLACE A PREDICTION</div><h2 id="bet-title">{selected.title}</h2><p>{selected.description}</p>
        <div className="choice-row">{selected.market_type === 'CUSTOM'
          ? selected.options.map(o=><button key={o.id} className={choice === o.id ? 'chosen' : ''} onClick={()=>setChoice(o.id)}>{o.label}</button>)
          : [true,false].map(v => <button key={String(v)} className={choice === v ? 'chosen ' + (v ? 'true-choice' : 'false-choice') : ''} onClick={() => setChoice(v)}>{v ? 'True' : 'False'}</button>)}</div>
        <div className="stake-line"><span>Fixed stake</span><strong>₦1,000</strong></div>
        <p className="fine-print">{mode === 'DEMO' ? 'This uses demo credits.' : 'This uses real money.'} Winners share the pool for this account type after resolution. Voided markets are refunded.</p>
        {error && <p className="error-banner" role="alert">{error}</p>}
        {Number(wallet?.balanceKobo || 0) < 100000 && <p role="alert">Your balance is below the ₦1,000 stake.</p>}
        {mode === 'REAL' && Number(wallet?.balanceKobo || 0) < 100000 && <button className="outline-pred full" onClick={()=>{setSelected(null);navigate('wallet')}}>Go to wallet</button>}
        <button className="primary-pred full" disabled={choice === null || busy || Number(wallet?.balanceKobo || 0) < 100000} onClick={placeBet}>{busy ? 'Recording…' : 'Confirm ₦1,000 prediction'}</button>
      </section>
    </div>}
    {notice && <div className="pred-toast" role="status"><CheckCircle2 size={17}/>{notice}</div>}
  </div>
}

function PageTitle({eyebrow,title,text}) { return <div className="pred-heading"><div className="eyebrow-pred">{eyebrow}</div><h1>{title}</h1><p>{text}</p></div> }
function SectionTitle({title,action}) { return <div className="pred-section-title"><h2>{title}</h2>{action && <button onClick={action}>View all <ArrowRight size={16}/></button>}</div> }
function Summary({icon:Icon,label,value,onClick}) { return <button className="summary-card" onClick={onClick}><span className="summary-icon"><Icon size={20}/></span><ArrowUpRight className="summary-arrow" size={16}/><strong>{value}</strong><small>{label}</small></button> }
function Empty({text}) { return <div className="pred-empty">{text}</div> }
function RealAccount({account,onRefresh}) {
  const [name,setName] = useState(''), [dob,setDob] = useState(''), [eligible,setEligible] = useState(false)
  const [busy,setBusy] = useState(false), [error,setError] = useState('')
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('')
    try { await post('/api/accounts/register',{legalName:name,dateOfBirth:dob,adultAndEligible:eligible}); await onRefresh() }
    catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return <section className="page-transition">
    <PageTitle eyebrow="REAL MONEY ACCOUNT" title="Set up your real account" text="Your cash wallet is separate from your demo wallet."/>
    {!account?.enabled && <div className="error-banner">Real-money payments are currently unavailable. You can continue using demo mode.</div>}
    {account?.account ? <div className="settings-form"><h2>{({PENDING:'Verification pending',REJECTED:'Verification declined',SUSPENDED:'Account suspended',APPROVED:'Account approved'})[account.account.status]}</h2>
      <p>Contact support if you need help with your account review.</p>
      <button className="outline-pred" onClick={async()=>{try { await onRefresh() } catch(err){setError(err.message)} }}>Refresh status</button>
      <a className="workspace-help" href="/help.html">Contact support <ArrowUpRight size={15}/></a></div>
      : <form className="settings-form" onSubmit={submit}>
        <label>Legal name<input required minLength={2} maxLength={100} autoComplete="name" value={name} onChange={e=>setName(e.target.value)}/></label>
        <label>Date of birth<input type="date" required min="1900-01-01" max={new Date().toISOString().slice(0,10)} value={dob} onChange={e=>setDob(e.target.value)}/></label>
        <label className="eligibility-check"><input type="checkbox" required checked={eligible} onChange={e=>setEligible(e.target.checked)}/> I am at least 18 and eligible to participate in my location.</label>
        <p>Registration requires an independent identity and eligibility review before deposits or predictions are available.</p>
        <button className="primary-pred" disabled={busy}>{busy ? 'Submitting…' : 'Register real account'}</button>
      </form>}
    {account?.account && <ResponsibleControls account={account.account} onRefresh={onRefresh}/>}
    {error && <p role="alert" className="error-banner">{error}</p>}
  </section>
}
function ResponsibleControls({account,onRefresh}) {
  const [deposit,setDeposit] = useState(''), [stake,setStake] = useState(''), [period,setPeriod] = useState('24H')
  const [message,setMessage] = useState(''), [busy,setBusy] = useState(false)
  useEffect(()=>{setDeposit(String(Number(account?.deposit_limit_kobo || 1000000)/100));setStake(String(Number(account?.stake_limit_kobo || 500000)/100))},[account])
  if (!account) return null
  async function save(e) {
    e.preventDefault(); setBusy(true); setMessage('')
    try { await post('/api/accounts/controls',{depositNaira:Number(deposit),stakeNaira:Number(stake)}); await onRefresh(); setMessage('Limits saved.') }
    catch(err) { setMessage(err.message) } finally { setBusy(false) }
  }
  async function exclude() {
    if (!window.confirm('Confirm self-exclusion for the selected period? It cannot be shortened.')) return
    setBusy(true); setMessage('')
    try { await post('/api/accounts/exclude',{period}); await onRefresh(); setMessage('Self-exclusion recorded.') }
    catch(err) { setMessage(err.message) } finally { setBusy(false) }
  }
  return <section className="settings-form"><h2>Responsible play controls</h2>
    <p>Limits apply over a rolling 24 hours. Limits can only be lowered here.</p>
    {account.excluded_permanently ? <p>Permanently self-excluded.</p> : account.excluded_until && new Date(account.excluded_until)>new Date() ? <p>Excluded until {new Date(account.excluded_until).toLocaleString()}.</p> : null}
    <form onSubmit={save} className="control-fields">
      <label>Deposit limit (₦)<input type="number" min="1" max={Number(account.deposit_limit_kobo)/100} required value={deposit} onChange={e=>setDeposit(e.target.value)}/></label>
      <label>Stake limit (₦)<input type="number" min="1" max={Number(account.stake_limit_kobo)/100} required value={stake} onChange={e=>setStake(e.target.value)}/></label>
      <button className="primary-pred" disabled={busy}>Save limits</button>
    </form>
    <label>Self-exclusion period<select value={period} onChange={e=>setPeriod(e.target.value)}><option value="24H">24 hours</option><option value="7D">7 days</option><option value="30D">30 days</option><option value="PERMANENT">Permanent</option></select></label>
    <button className="outline-pred" disabled={busy || account.excluded_permanently} onClick={exclude}>Self-exclude</button>
    {message && <p role="status">{message}</p>}
  </section>
}
function DepositPanel({onRefresh,disabled}) {
  const [amount,setAmount] = useState(''), [busy,setBusy] = useState(false), [error,setError] = useState('')
  const [deposits,setDeposits] = useState([])
  async function load() { const data = await api('/api/accounts/deposits'); setDeposits(data.deposits) }
  useEffect(() => { load().catch(err=>setError(err.message)) }, [])
  async function deposit(e) {
    e.preventDefault(); setBusy(true); setError('')
    try { const data = await post('/api/accounts/deposits',{amountNaira:Number(amount)}); location.assign(data.checkoutUrl) }
    catch(err) { setError(err.message); setBusy(false) }
  }
  async function verify(reference) {
    setBusy(true); setError('')
    try { const result = await post('/api/accounts/deposits/' + reference + '/confirm',{}); if(result.status !== 'CREDITED') setError('Payment is still pending.'); await load(); await onRefresh() }
    catch(err) { setError(err.message) } finally { setBusy(false) }
  }
  return <section className="deposit-panel"><form className="settings-form" onSubmit={deposit}>
    <h2>Deposit money</h2><label>Amount in naira<input type="number" required min="1000" max="1000000" step="1" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="1000"/></label>
    <p>Complete checkout securely. Your balance updates after the payment is verified.</p>
    <button className="primary-pred" disabled={busy || disabled}>{busy ? 'Please wait…' : 'Continue to payment'}</button>
  </form>
  {deposits.filter(d=>d.status==='PENDING').map(d=><div className="list-row" key={d.reference}><span>{money(d.amount_kobo)} · Pending</span><button className="outline-pred" disabled={busy} onClick={()=>verify(d.reference)}>Check payment</button></div>)}
  {error && <p role="alert" className="error-banner">{error}</p>}</section>
}
function MarketCard({market:m,onBet,disabled}) {
  const total = Number(m.total_kobo), pct = total ? Math.round(Number(m.true_kobo) / total * 100) : null
  const open = isOpen(m)
  return <article className="market-card">
    <div className="market-meta"><span>{m.category}</span><small><Clock3 size={13}/>{open ? 'Closes ' + date(m.closes_at) : m.status === 'OPEN' ? 'Awaiting result' : 'Resolved ' + m.status}</small></div>
    <h3>{m.title}</h3><p className="market-description">{m.description}</p>
    <RelatedNews category={m.category} collapsible/>
    <div className="pool-line"><span>Pool</span><strong>{money(m.total_kobo)}</strong></div>
    {m.market_type === 'CUSTOM' ? <>
      <div className="outcome-list">{m.options.map(o=>{
        const share = total ? Math.round(Number(o.total_kobo)/total*100) : null
        return <button className="outcome-option" key={o.id} disabled={!open || disabled || Boolean(m.my_bet_id)} onClick={()=>onBet(m,o.id)}>
          <span className="outcome-fill" style={{width:(share || 0)+'%'}}/><span>{o.label}</span><b>{share === null ? '—' : share+'%'}</b>
        </button>
      })}</div>
      <div className="pool-caption"><span>Share of stakes</span><span>{m.participants} participants</span></div>
    </> : <>
      <div className="pool-bar"><span style={{width:(pct ?? 50) + '%'}}/></div>
      <div className="pool-caption"><span>{pct === null ? 'No predictions yet' : 'True ' + pct + '%'} </span><span>{m.participants} participants</span></div>
    </>}
    {m.resolved_label && <div className="already-bet"><Check size={15}/> Result · {m.resolved_label}</div>}
    {m.my_bet_id ? <div className="already-bet"><Check size={15}/> Your prediction · {m.my_option_id ? m.options.find(o=>o.id===m.my_option_id)?.label : m.my_choice ? 'True' : 'False'}</div>
      : m.market_type === 'CUSTOM' ? <small className="outcome-hint">{open ? 'Select an outcome to predict' : 'Market closed'}</small>
      : <button className="outline-pred" disabled={!open || disabled} onClick={() => onBet(m)}>{open ? 'Make a prediction' : 'Market closed'} <ArrowRight size={15}/></button>}
  </article>
}
function BetList({bets}) {
  if (!bets.length) return <Empty text="You have no predictions yet."/>
  return <div className="table-list">{bets.map(b => <div className="list-row" key={b.id}><span className="row-icon"><Target size={18}/></span><span><strong>{b.title}</strong><small>{b.option_label || (b.choice ? 'True' : 'False')} · {date(b.created_at)} · {b.status === 'OPEN' ? 'Pending' : b.resolved_label || b.status}</small>{b.status !== 'OPEN' && <small>Returned {money(b.payout_kobo)}</small>}</span><b>{money(b.stake_kobo)}</b></div>)}</div>
}
function Profile({user,onSave}) {
  const [name,setName] = useState(user?.name || ''), [username,setUsername] = useState(user?.username || ''), [message,setMessage] = useState('')
  async function submit(e) { e.preventDefault(); try { await onSave({name,username}); setMessage('') } catch (err) { setMessage(err.message) } }
  return <><PageTitle eyebrow="ACCOUNT" title="Your profile" text="Manage your member details."/><form className="settings-form" onSubmit={submit}>
    <label>Display name<input required minLength={2} maxLength={80} value={name} onChange={e => setName(e.target.value)}/></label>
    <label>Username<input required pattern="[a-z0-9_]{3,24}" value={username} onChange={e => setUsername(e.target.value.toLowerCase())}/></label>
    <label>Email address<input readOnly value={user?.email || ''}/></label>
    {message && <p role="alert">{message}</p>}<button className="primary-pred">Save changes <Check size={16}/></button>
  </form></>
}
function Guide({onExplore}) { return <><PageTitle eyebrow="HELP CENTRE" title="How it works" text="A guide to prediction markets and account modes."/><div className="guide-visual"><span>Prediction guide</span></div><div className="guide-grid">{[
  ['01','Choose a market','Read the question, closing time, and resolution criteria.'],
  ['02','Pick an outcome','Choose a named outcome or True/False. Each prediction stakes exactly ₦1,000 from the selected wallet. You can predict once per market in each mode.'],
  ['03','Track the result','After closing, an administrator resolves the outcome using the stated criteria. Winners share the pool. A void market refunds stakes.'],
  ['04','Review your history','Find your predictions and wallet transactions in the workspace. Demo credit has no cash value.'],
].map(([n,t,d]) => <article className="guide-card" key={n}><span>{n}</span><h3>{t}</h3><p>{d}</p></article>)}</div><button className="primary-pred" onClick={onExplore}>Explore markets <ArrowRight size={16}/></button></> }
function Community({onNotice}) {
  const [posts,setPosts] = useState([]), [draft,setDraft] = useState(''), [error,setError] = useState('')
  useEffect(() => { api('/api/feed').then(d => setPosts(d.posts)).catch(e => setError(e.message)) }, [])
  async function submit(e) { e.preventDefault(); try { const d = await post('/api/feed',{body:draft}); setPosts(p => [d.post,...p]); setDraft(''); onNotice('Update published.') } catch (err) { setError(err.message) } }
  return <><PageTitle eyebrow="DISCUSSION" title="Community" text="Discuss the outcomes and evidence behind predictions."/>
    <form className="settings-form" onSubmit={submit}><label>Share an update<textarea maxLength={500} value={draft} onChange={e => setDraft(e.target.value)} required/></label><button className="primary-pred" disabled={!draft.trim()}><Plus size={16}/> Publish</button></form>
    {error && <p role="alert">{error}</p>}<SectionTitle title="Recent updates"/>{posts.map(p => <article className="community-post" key={p.id}><strong>{p.author_name || 'Member'}</strong><small>{date(p.created_at)}</small><p>{p.body}</p></article>)}{!posts.length && <Empty text="No updates yet."/>}</>
}
function MarketAdmin({markets,onRefresh,onNotice}) {
  const [adminKey,setAdminKey] = useState(''), [realEnabled,setRealEnabled] = useState(false)
  const [title,setTitle] = useState(''), [description,setDescription] = useState(''), [category,setCategory] = useState('Other'), [closes,setCloses] = useState(''), [marketId,setMarketId] = useState(''), [outcome,setOutcome] = useState(''), [error,setError] = useState('')
  const [marketType,setMarketType] = useState('CUSTOM'), [options,setOptions] = useState(['',''])
  const resolving = markets.find(m=>m.id===marketId)
  async function create(e) {
    e.preventDefault()
    const labels = options.map(x=>x.trim())
    if (marketType==='CUSTOM' && (labels.some(x=>!x) || new Set(labels.map(x=>x.toLowerCase())).size !== labels.length)) return setError('Enter distinct labels for every outcome.')
    try {
      await post('/api/predictions/markets',{title,description,category,closesAt:new Date(closes).toISOString(),realEnabled,marketType,...(marketType==='CUSTOM'?{options:labels}:{})},adminKey)
      setTitle('');setDescription('');setCloses('');setRealEnabled(false);setOptions(['','']);setError('');await onRefresh();onNotice('Market created.')
    } catch (err) { setError(err.message) }
  }
  async function resolve(e) {
    e.preventDefault()
    if (!window.confirm('Confirm final market resolution? This distributes payouts across both account modes.')) return
    const result = resolving?.market_type==='CUSTOM' && outcome!=='VOID' ? {outcome:'OPTION',optionId:outcome} : {outcome}
    try { await post('/api/predictions/markets/' + marketId + '/resolve',result,adminKey);setError('');await onRefresh();onNotice('Market resolved.') } catch (err) { setError(err.message) }
  }
  return <details className="admin-panel"><summary>Market management</summary><label className="admin-key">Administrator key<input type="password" autoComplete="off" value={adminKey} onChange={e=>setAdminKey(e.target.value)}/></label><SupportInbox adminKey={adminKey}/><AccountReview adminKey={adminKey}/><ComplianceAudit adminKey={adminKey}/><form className="settings-form" onSubmit={create}>
    <label>Question<input value={title} onChange={e=>setTitle(e.target.value)} minLength={8} maxLength={180} required/></label>
    <label>Resolution criteria<textarea value={description} onChange={e=>setDescription(e.target.value)} minLength={20} maxLength={1500} required/></label>
    <label>Market type<select value={marketType} onChange={e=>setMarketType(e.target.value)}><option value="CUSTOM">Named outcomes</option><option value="BINARY">True / False</option></select></label>
    {marketType==='CUSTOM' && <fieldset className="option-editor"><legend>Outcome options</legend>
      {options.map((label,i)=><div className="option-edit-row" key={i}><input aria-label={'Outcome '+(i+1)} placeholder={'Outcome '+(i+1)} value={label} maxLength={60} required onChange={e=>setOptions(a=>a.map((v,j)=>j===i?e.target.value:v))}/>
        {options.length>2 && <button type="button" className="outline-pred" onClick={()=>setOptions(a=>a.filter((_,j)=>j!==i))}>Remove</button>}</div>)}
      {options.length<8 && <button type="button" className="outline-pred" onClick={()=>setOptions(a=>[...a,''])}><Plus size={15}/> Add outcome</button>}
    </fieldset>}
    <label>Category<select value={category} onChange={e=>setCategory(e.target.value)}>{categories.slice(1).map(c=><option key={c}>{c}</option>)}</select></label>
    <label>Closing time<input type="datetime-local" value={closes} onChange={e=>setCloses(e.target.value)} required/></label><label className="eligibility-check"><input type="checkbox" checked={realEnabled} onChange={e=>setRealEnabled(e.target.checked)}/> Allow real-money entries after operational review</label><button className="primary-pred">Create market</button>
  </form><form className="settings-form" onSubmit={resolve}><label>Closed market<select value={marketId} onChange={e=>{setMarketId(e.target.value);setOutcome('')}} required><option value="">Select market</option>{markets.filter(m=>m.status==='OPEN' && !isOpen(m)).map(m=><option key={m.id} value={m.id}>{m.title}</option>)}</select></label>
    <label>Outcome<select value={outcome} onChange={e=>setOutcome(e.target.value)} required><option value="">Select result</option>
      {resolving?.market_type==='CUSTOM' ? resolving.options.map(o=><option key={o.id} value={o.id}>{o.label}</option>) : <><option>TRUE</option><option>FALSE</option></>}
      <option>VOID</option></select></label><button className="primary-pred" disabled={!marketId || !outcome}>Resolve market</button></form>{error && <p role="alert">{error}</p>}</details>
}
function ComplianceAudit({adminKey}) {
  const [events,setEvents]=useState(null), [error,setError]=useState('')
  async function load() {
    try { const data=await api('/api/accounts/audit',{headers:{'X-Prediction-Admin-Key':adminKey}}); setEvents(data.events); setError('') }
    catch(err) { setError(err.message) }
  }
  return <details className="support-inbox"><summary>Compliance audit</summary>
    <button className="outline-pred" disabled={!adminKey} onClick={load}>Load recent events</button>
    {error && <p role="alert">{error}</p>}
    {events?.map(e=><article className="community-post" key={e.id}><strong>{e.event}</strong><small>{date(e.created_at)} · {e.actor}</small>
      <p>{e.user_address || 'Program'} · {JSON.stringify(e.details)}</p></article>)}
  </details>
}
function AccountReview({adminKey}) {
  const [items,setItems] = useState(null), [error,setError] = useState('')
  const headers = {'X-Prediction-Admin-Key':adminKey}
  async function load() {
    try { const data = await api('/api/accounts/review',{headers}); setItems(data.accounts); setError('') }
    catch(err) { setError(err.message) }
  }
  async function review(address,decision) {
    if (!window.confirm('Record this compliance decision?')) return
    try { await api('/api/accounts/review/' + encodeURIComponent(address),{method:'PATCH',headers,body:JSON.stringify(decision)}); await load() }
    catch(err) { setError(err.message) }
  }
  return <section className="support-inbox"><button className="outline-pred" onClick={load}>Review real accounts</button>
    {error && <p role="alert">{error}</p>}
    {items?.length === 0 && <p>No accounts to review.</p>}
    {items?.map(a=><ReviewForm key={a.user_address} account={a} onReview={decision=>review(a.user_address,decision)}/>)}
  </section>
}
function ReviewForm({account,onReview}) {
  const [reference,setReference]=useState(''), [jurisdiction,setJurisdiction]=useState(''), [expiry,setExpiry]=useState('')
  const [checks,setChecks]=useState({identity:false,age:false,eligibility:false,aml:false})
  const [error,setError]=useState('')
  function decide(status) {
    setError('')
    if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{2,99}$/.test(reference)) return setError('Enter a valid external evidence reference.')
    if (status === 'APPROVED') {
      if (!expiry || !/^NG-[A-Z]{2}$/.test(jurisdiction) || !Object.values(checks).every(Boolean)) return setError('Complete the jurisdiction, expiry and all external checks.')
      onReview({status,reference,jurisdiction,expiresAt:new Date(expiry+'T23:59:59Z').toISOString(),checks})
    } else onReview({status,reference})
  }
  return <article className="community-post review-form"><strong>{account.legal_name} · {account.status}</strong>
    <p>{account.email} · DOB {String(account.date_of_birth).slice(0,10)}</p>
    <label>External review reference<input value={reference} onChange={e=>setReference(e.target.value)} placeholder="Evidence record ID"/></label>
    <>
      <label>Verified jurisdiction<input value={jurisdiction} onChange={e=>setJurisdiction(e.target.value.toUpperCase())} placeholder="NG-FC"/></label>
      <label>Verification expiry<input type="date" value={expiry} onChange={e=>setExpiry(e.target.value)}/></label>
      {Object.keys(checks).map(k=><label className="eligibility-check" key={k}><input type="checkbox" checked={checks[k]} onChange={e=>setChecks(c=>({...c,[k]:e.target.checked}))}/> {k.toUpperCase()} verified externally</label>)}
      <button className="outline-pred" onClick={()=>decide('APPROVED')}>Approve</button>
    </>
    <button className="outline-pred" onClick={()=>decide(account.status==='PENDING'?'REJECTED':'SUSPENDED')}>{account.status==='PENDING'?'Reject':'Suspend'}</button>
    {error && <p role="alert">{error}</p>}
  </article>
}
function SupportInbox({adminKey}) {
  const [items,setItems]=useState(null),[error,setError]=useState('')
  async function load() {
    try { const data=await api('/api/admin/support',{headers:{'X-Prediction-Admin-Key':adminKey}});setItems(data.requests);setError('') }
    catch(err){setError(err.message)}
  }
  async function close(id) {
    try { await api('/api/admin/support/'+id,{method:'PATCH',body:'{}',headers:{'X-Prediction-Admin-Key':adminKey}});await load() }
    catch(err){setError(err.message)}
  }
  return <details className="support-inbox"><summary>Support inbox</summary><button className="outline-pred" disabled={!adminKey} onClick={load}>Load requests</button>
    {error && <p role="alert">{error}</p>}{items?.length===0 && <p>No requests.</p>}
    {items?.map(item=><article className="community-post" key={item.id}><strong>{item.topic} · {item.status}</strong><small>{item.email}</small><p>{item.message}</p>
      {item.status==='OPEN' && <button className="outline-pred" onClick={()=>close(item.id)}>Close request</button>}</article>)}</details>
}
