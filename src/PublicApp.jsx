import React, { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, BarChart3, BookOpen, Check, CheckCircle2, ChevronDown, Eye, EyeOff, HelpCircle, LockKeyhole, Menu, MessageCircle, ShieldCheck, Target, Wallet, X } from 'lucide-react'
import { TERMS_VERSION } from '../shared/policies.js'
import { MARKET_CATEGORIES } from '../shared/market-categories.js'
import BrandMark from './BrandMark.jsx'
import { categoryIcons } from './categoryIcons.jsx'
import './public-app.css'

const links = [
  ['/about.html','About'], ['/how-it-works.html','How it works'], ['/rules.html','Market rules'], ['/help.html','Help'],
]
const policies = [
  ['/terms.html','Terms & Conditions'], ['/privacy.html','Privacy Notice'],
  ['/responsible-play.html','Responsible play'], ['/rules.html','Market rules'], ['/help.html','Help & support'],
]
const pageName = () => {
  const name = location.pathname.split('/').pop()?.replace('.html','') || 'index'
  if (name === 'auth') return new URLSearchParams(location.search).get('mode') === 'signup' ? 'signup' : 'login'
  if (['index','web'].includes(name)) return 'welcome'
  return name
}
async function request(path, body) {
  const r = await fetch(path, { method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(data.error || 'Request failed. Please try again.')
  return data
}
function destination() {
  try {
    const url = new URL(new URLSearchParams(location.search).get('next') || '/dashboard.html', location.origin)
    if (url.origin !== location.origin) return '/dashboard.html'
    const legacy = {'/learn.html':'guide','/get_started.html':'guide','/quests&bounties.html':'markets','/governance.html':'markets','/community.html':'community','/quests':'markets','/community':'community','/governance':'markets','/learn':'guide'}
    if (legacy[url.pathname.toLowerCase()]) return '/dashboard.html#' + legacy[url.pathname.toLowerCase()]
    if (!['/dashboard.html','/index.html'].includes(url.pathname)) return '/dashboard.html'
    const category = url.searchParams.get('category')
    return '/dashboard.html' + (MARKET_CATEGORIES.includes(category) ? '?category='+encodeURIComponent(category) : '') + (url.hash || (MARKET_CATEGORIES.includes(category) ? '#/markets' : ''))
  } catch { return '/dashboard.html' }
}
function Brand() {
  return <a className="public-brand" href="/index.html" aria-label="Kawfee Odds home"><BrandMark/><span>Kawfee <b>Odds</b></span></a>
}
function Header({page}) {
  const [open,setOpen] = useState(false)
  return <><a className="skip-link" href="#main">Skip to content</a><header className="public-header"><div className="public-container header-inner">
    <Brand/><button className="public-menu" onClick={()=>setOpen(!open)} aria-label={open?'Close navigation':'Open navigation'} aria-expanded={open}>{open?<X size={22}/>:<Menu size={22}/>}</button>
    <nav className={open?'public-nav open':'public-nav'} aria-label="Public navigation">
      {links.map(([href,label])=><a key={href} href={href} aria-current={page===href.slice(1,-5)?'page':undefined}>{label}</a>)}
      <div className="public-auth-links"><a className="public-login-link" href="/login.html">Log in</a><a className="public-button" href="/signup.html">Create account <ArrowRight size={16}/></a></div>
    </nav>
  </div></header></>
}
function Footer() {
  return <footer className="public-footer"><div className="public-container"><div className="footer-top"><div><Brand/><p>A clearer way to explore prediction markets.</p></div>
    <nav aria-label="Policies and support"><a href="/about.html">About</a>{policies.map(([href,label])=><a key={href} href={href}>{label}</a>)}</nav></div>
    <div className="footer-bottom"><span>© {new Date().getFullYear()} Kawfee Odds</span><span>Demo and real-money account modes</span></div></div></footer>
}
const steps = [
  [Target,'Explore a question','Read the question, closing time and resolution criteria.'],
  [CheckCircle2,'Choose an outcome','Each prediction uses a fixed ₦1,000 from your selected wallet.'],
  [BarChart3,'Follow the result','Track your prediction and the outcome in your account.'],
]
function CategoryShowcase() {
  return <section className="public-container category-showcase">
    <div className="section-heading-public"><div><div className="public-kicker"><span/> EXPLORE MARKETS</div><h2>Browse by category</h2></div><p>Find the questions that interest you.</p></div>
    <div className="category-showcase-grid">{MARKET_CATEGORIES.map(category=>{
      const Icon=categoryIcons[category]
      return <a className="category-tile" key={category} href={'/dashboard.html?category='+encodeURIComponent(category)+'#/markets'}>
        <span className="category-tile-icon"><Icon size={21}/></span><strong>{category}</strong><ArrowRight size={15}/>
      </a>
    })}</div>
    <p className="category-note">Shares and Crypto are prediction topics. Kawfee Odds does not exchange or custody those assets.</p>
  </section>
}
function BirdGallery() {
  return <div className="bird-gallery" aria-label="Colors and birds inspiring Kawfee Odds">
    <img src="/bird-turquoise.jpg" alt="Turquoise and copper bird" loading="lazy"/>
    <img src="/bird-forest.jpg" alt="Black and white crested bird in a forest" loading="lazy"/>
    <img src="/bird-woodpecker.jpg" alt="Red-crested woodpecker on a tree" loading="lazy"/>
  </div>
}
function AboutFeature() {
  return <section className="public-container about-feature"><BirdGallery/><div>
    <div className="public-kicker"><span/> ABOUT THE PLATFORM</div><h2>Meet Kawfee Odds</h2>
    <p>Explore questions about sport, technology, markets and public events. Compare possible outcomes, make a prediction and follow the result in your dashboard.</p>
    <a className="inline-link" href="/about.html">About Kawfee Odds <ArrowRight size={16}/></a>
  </div></section>
}
function Welcome() {
  const [example,setExample] = useState(null)
  return <main id="main">
    <section className="welcome-hero public-container">
      <div className="welcome-copy"><div className="public-kicker"><span/> PREDICTION PLATFORM</div>
        <h1>Explore questions.<br/><em>Predict outcomes.</em></h1>
        <p>Explore questions, compare named outcomes or True/False choices, and follow the results from your dashboard.</p>
        <div className="welcome-actions"><a className="public-button" href="/signup.html">Create your account <ArrowRight size={18}/></a><a className="public-secondary" href="/how-it-works.html">See how it works</a></div>
        <div className="welcome-note"><ShieldCheck size={17}/> ₦1,000 per prediction · Demo and real modes</div>
      </div>
      <div className="welcome-art"><div className="art-image" aria-hidden="true"/><div className="art-ring ring-one"/><div className="art-ring ring-two"/>
        <div className="example-card"><div className="example-top"><span className="example-dot"/> INTERACTIVE EXAMPLE</div>
          <strong>Who wins the exhibition debate?</strong><div className="example-choices">{['Ada','Bayo','Draw'].map(v=><button key={v} aria-pressed={example===v} onClick={()=>setExample(v)}>{v}</button>)}</div>
          <small aria-live="polite">{example===null?'Try a choice · No stake placed':'Example selected · No stake placed'}</small>
        </div>
      </div>
    </section>
    <CategoryShowcase/>
    <section className="public-section steps-section"><div className="public-container"><div className="section-heading-public"><div><div className="public-kicker"><span/> THE PROCESS</div><h2>How it works</h2></div><a className="inline-link" href="/how-it-works.html">Read the guide <ArrowRight size={16}/></a></div>
      <div className="public-steps">{steps.map(([Icon,title,desc],i)=><article key={title}><div className="step-top"><span className="step-icon"><Icon size={22}/></span><small>0{i+1}</small></div><h3>{title}</h3><p>{desc}</p></article>)}</div>
    </div></section>
    <AboutFeature/>
    <section className="public-container welcome-cta"><div><h2>Know the rules before you begin.</h2><p>Review market settlement, account terms and responsible play guidance.</p></div><a className="public-secondary" href="/rules.html">Explore the rules <ArrowRight size={16}/></a></section>
  </main>
}
function Auth({mode}) {
  const signup = mode === 'signup'
  const [show,setShow] = useState(false), [password,setPassword] = useState(''), [confirm,setConfirm] = useState('')
  const [accepted,setAccepted] = useState(false), [busy,setBusy] = useState(false), [error,setError] = useState('')
  const next = new URLSearchParams(location.search).get('next')
  const other = '/' + (signup?'login':'signup') + '.html' + (next?'?next='+encodeURIComponent(next):'')
  async function submit(e) {
    e.preventDefault(); setError('')
    if (signup && password !== confirm) return setError('Your passwords do not match.')
    if (signup && !accepted) return setError('Please accept the Terms & Conditions to continue.')
    const data = Object.fromEntries(new FormData(e.currentTarget))
    data.password = password
    if (signup) { data.confirmPassword = confirm; data.termsAccepted = true; data.termsVersion = TERMS_VERSION }
    setBusy(true)
    try { await request(signup?'/api/auth/register':'/api/auth/login',data); location.assign(destination()) }
    catch (err) { setError(err.message); setBusy(false) }
  }
  return <main id="main" className="auth-layout public-container">
    <aside className="auth-intro"><div className="public-kicker"><span/> MEMBER ACCESS</div><h1>{signup?'Create your account.':'Welcome back.'}</h1>
      <p>{signup?'Start with demo credits and register a real account where available.':'Sign in to view your predictions, balance and account activity.'}</p>
      <div className="auth-art" aria-hidden="true"/>
      <div className="auth-intro-note"><ShieldCheck size={18}/> Email and password access</div>
    </aside>
    <section className="public-form-card"><div className="auth-switch"><a className={!signup?'active':''} href={signup?other:'/login.html'}>Log in</a><a className={signup?'active':''} href={signup?'/signup.html':other}>Sign up</a></div>
      <h2>{signup?'Create account':'Log in'}</h2><p className="form-subtitle">{signup?'Enter your details to get started.':'Enter your account details to continue.'}</p>
      <form className="public-form" onSubmit={submit}>
        {signup && <><label>Full name<input name="name" autoComplete="name" minLength={2} maxLength={80} required placeholder="Your full name"/></label>
        <label>Username<input name="username" autoComplete="username" minLength={3} maxLength={24} pattern="[A-Za-z0-9_]{3,24}" required placeholder="Choose a username"/><small>3–24 letters, numbers or underscores.</small></label></>}
        <label>Email address<input name="email" type="email" autoComplete="email" maxLength={254} required placeholder="you@example.com"/></label>
        {signup && <label>Phone number<input name="phone" type="tel" autoComplete="tel" minLength={7} maxLength={25} required placeholder="+234 …"/></label>}
        <label>Password<span className="password-input"><input name="password" type={show?'text':'password'} autoComplete={signup?'new-password':'current-password'} minLength={signup?12:1} maxLength={128} required value={password} onChange={e=>setPassword(e.target.value)} placeholder={signup?'At least 12 characters':'Your password'}/>
          <button type="button" aria-label={show?'Hide password':'Show password'} onClick={()=>setShow(!show)}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button></span>
          {signup && <small>{password.length ? password.length>=12?'Length requirement met':'Use at least 12 characters.' : 'Use a unique password of at least 12 characters.'}</small>}</label>
        {signup && <><label>Confirm password<input type={show?'text':'password'} autoComplete="new-password" minLength={12} maxLength={128} required value={confirm} onChange={e=>setConfirm(e.target.value)} placeholder="Repeat your password"/></label>
          <label className="check-label"><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)} required/><span>I accept the <a href="/terms.html" target="_blank" rel="noreferrer">Terms & Conditions</a> and have read the <a href="/privacy.html" target="_blank" rel="noreferrer">Privacy Notice</a>.</span></label></>}
        {!signup && <a className="forgot-link" href="/forgot-password.html">Forgot password?</a>}
        {error && <p className="public-error" role="alert">{error}</p>}
        <button className="public-button form-submit" disabled={busy}>{busy?'Please wait…':signup?'Create account':'Log in'} <ArrowRight size={17}/></button>
      </form><p className="form-switch-text">{signup?'Already a member?':'New to Kawfee Odds?'} <a href={other}>{signup?'Log in':'Create an account'}</a></p>
    </section>
  </main>
}
function Reset() {
  const [email,setEmail]=useState(''),[sent,setSent]=useState(false),[done,setDone]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('')
  async function submit(e) {
    e.preventDefault();setError('');setBusy(true)
    const data=Object.fromEntries(new FormData(e.currentTarget))
    try {
      if (!sent) { const result=await request('/api/auth/password-reset/request',{email});setMessage(result.message);setSent(true) }
      else { if(data.password!==data.confirmPassword) throw Error('Your passwords do not match.');await request('/api/auth/password-reset/confirm',{...data,email});setDone(true) }
    } catch(err){setError(err.message)} finally{setBusy(false)}
  }
  return <main id="main" className="simple-form-wrap"><section className="public-form-card"><div className="public-kicker"><span/> ACCOUNT RECOVERY</div><h1>Reset your password</h1>
    <p className="form-subtitle">{done?'Your password has been reset.':sent?message:'Enter your email to request a six-digit reset code.'}</p>
    {!done && <form className="public-form" onSubmit={submit}>
      {!sent?<label>Email address<input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label>:<>
        <label>Reset code<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} required/></label>
        <label>New password<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required/></label>
        <label>Confirm password<input name="confirmPassword" type="password" autoComplete="new-password" minLength={12} maxLength={128} required/></label></>}
      {error && <p className="public-error" role="alert">{error}</p>}<button className="public-button" disabled={busy}>{busy?'Please wait…':sent?'Reset password':'Send reset code'}</button>
      {sent && <button className="public-text-button" type="button" onClick={()=>{setSent(false);setError('')}}>Request another code</button>}
    </form>}<a className="back-link" href="/login.html"><ArrowLeft size={15}/> Back to log in</a></section></main>
}
function SupportForm() {
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[reference,setReference]=useState('')
  async function submit(e) {
    e.preventDefault();setBusy(true);setError('')
    const form=e.currentTarget
    try { const result=await request('/api/support',Object.fromEntries(new FormData(form)));setReference(result.reference);form.reset() }
    catch(err){setError(err.message)} finally{setBusy(false)}
  }
  return <section className="support-form"><h2>Contact support</h2><p>Send a request to the support queue. Include enough detail to explain the issue. Never include passwords or reset codes.</p>
    {reference && <p className="public-success" role="status">Request received. Reference {reference}</p>}
    <form className="public-form" onSubmit={submit}>
      <label>Email address<input name="email" type="email" autoComplete="email" required maxLength={254}/></label>
      <label>Topic<select name="topic">{['Account access','Predictions','Privacy request','Other'].map(t=><option key={t}>{t}</option>)}</select></label>
      <label>Message<textarea name="message" minLength={20} maxLength={2000} required rows={5}/></label>
      {error && <p className="public-error" role="alert">{error}</p>}<button className="public-button" disabled={busy}>{busy?'Sending…':'Submit request'}</button>
    </form></section>
}
const content = {
  about: {title:'About Kawfee Odds',intro:'A place to explore prediction markets and follow how outcomes resolve.',sections:[
    ['Our platform','Kawfee Odds lets members compare possible outcomes on questions across sports, technology, business, politics and other topics. Each market publishes its closing time and resolution criteria.'],
    ['Two account modes','New members can explore with ₦10,000 in non-cash demo credit. Real-money access, where available, requires verification and confirmed deposits. The wallets and prediction pools are separate.'],
    ['How outcomes work','A market can offer named choices, such as competitors, or True/False. The displayed percentages show the share of stakes on each outcome. Results are resolved using the published criteria.'],
    ['Responsible participation','Real-money predictions carry a risk of loss. Review the market rules and responsible play guidance before participating. Account controls are available in Profile.'],
  ]},
  'how-it-works': {title:'How it works',intro:'A guide to Kawfee Odds account modes and predictions.',sections:[
    ['Create an account','Sign up with your name, username, email, phone number and password. Your demo wallet starts with ₦10,000 in non-cash credits. Switch to Real money to register a separate account where available. Real accounts require independent verification and a confirmed deposit.'],
    ['Explore markets','Read each question, closing time and resolution criteria. Choose an open market that interests you.'],
    ['Make a prediction','Choose a listed outcome, such as a competitor, or True/False for a binary question. Confirm the fixed ₦1,000 stake from your selected wallet. You can make one prediction per market in each mode.'],
    ['Track outcomes','After a market closes, an administrator resolves it using the published criteria. Review your choices and ledger in My predictions and Naira wallet.'],
  ]},
  rules: {title:'Market rules',intro:'How predictions, closing times and outcomes work across account modes.',sections:[
    ['Fixed stake','Every prediction uses exactly ₦1,000 from the selected wallet. A member can enter each market once per mode. Entries cannot be changed after confirmation.'],
    ['Closing and resolution','Entries stop at the listed closing time. Each market describes the evidence used to determine the winning outcome. An administrator records the result after closing.'],
    ['Outcome percentages','Percentages show the share of stakes placed on each outcome in the selected account mode. They reflect participation and do not guarantee the result.'],
    ['Payouts and refunds','Winners share the total stake pool proportionally. With equal stakes, each winner receives an equal share. A void market or a market with no winning entries refunds the stakes. Rounding is in kobo.'],
    ['Demo limitations','Demo credits have no cash value and cannot be transferred. Real-money markets require an approved account and verified funds. Pools are separate for each mode. Example markets are illustrative.'],
  ]},
  terms: {title:'Terms & Conditions',intro:'Version '+TERMS_VERSION+' · These terms cover demo and real-money account modes.',sections:[
    ['Using Kawfee Odds','Kawfee Odds provides prediction markets with named outcomes or True/False choices, and separate demo and, where enabled, real-money accounts. By creating an account or accepting these terms, you agree to use the service in accordance with these terms and applicable law.'],
    ['Your account','Provide accurate account details, keep your password secure and do not share access. Contact support if you suspect unauthorised access.'],
    ['Predictions and credits','Each entry uses ₦1,000 from the selected wallet. Demo credits have no cash value and cannot be transferred. Real accounts require eligibility review and confirmed deposits. Real-money predictions carry a risk of loss. Market rules describe closing, resolution and refunds.'],
    ['Responsible participation','Real accounts are subject to location verification, account review and spending limits. You can lower limits or self-exclude in Profile. Self-exclusion cannot be shortened through the application.'],
    ['Acceptable use','Do not manipulate markets, impersonate others, interfere with the service, submit abusive content or attempt to access another member’s account.'],
    ['Availability and changes','The service may be interrupted for maintenance. Features and terms may change. When terms change, members will be asked to review and accept the current version before using the workspace.'],
    ['Questions and disputes','Use Help & support to report an account issue or question a market result. Include the market name and relevant evidence. Nothing in these terms removes rights that cannot lawfully be excluded.'],
  ]},
  privacy: {title:'Privacy Notice',intro:'How Kawfee Odds handles account and activity information.',sections:[
    ['Information we use','We store your name, username, email, phone number, password hash, session records, predictions, wallet ledgers and community posts. Real-account registration also stores your legal name and date of birth. Payment references and amounts are stored for deposit verification. Support requests include the email and message you submit.'],
    ['Compliance records','We record account review references, verification decisions, authorized jurisdiction, spending limits, self-exclusion and related audit events. A trusted location service may process your IP address to verify eligibility.'],
    ['Why we use it','Account details and session cookies enable sign-in and account security. Prediction and ledger records operate the demo. Support information helps respond to requests. Password recovery uses an email delivery provider when configured.'],
    ['Visibility and sharing','Your display name and community posts may be visible to other members. Administrators can access support requests and market management tools. Hosting, email and payment providers may process data to operate the service. Real-account reviewers can access registration details.'],
    ['Cookies and retention','A session cookie keeps you signed in. Signing out ends that session. Account and prediction records remain in the database until the operator removes them. Backup retention depends on the deployment.'],
    ['Your choices','You can edit your display name and username in Profile. Use Help & support to request access, correction, deletion or other privacy assistance. Requests may require identity verification. You may also contact the Nigeria Data Protection Commission.'],
  ]},
  'responsible-play': {title:'Responsible play',intro:'Keep prediction activity in perspective.',sections:[
    ['Set boundaries','Decide how much time you want to spend here. Take regular breaks and avoid making predictions when you feel pressured.'],
    ['Understand the stakes','Demo credits have no cash value. Real-money predictions can result in financial loss. Results are uncertain and past outcomes do not guarantee future results.'],
    ['Take a break','Sign out whenever you want to pause. If prediction activity is affecting your wellbeing or finances elsewhere, consider speaking with a trusted person or a qualified support professional.'],
  ]},
}
function Information({page}) {
  const doc=content[page]
  if(page==='help') return <main id="main" className="public-container info-layout"><div className="info-heading"><div className="public-kicker"><span/> HELP CENTRE</div><h1>Help & support</h1><p>Find answers or send a support request.</p></div>
    <div className="info-body"><section><h2>Frequently asked questions</h2>{[
      ['Is this real money?','Demo credits have no cash value. Where enabled, real accounts use a separate cash wallet after verification and confirmed deposits.'],
      ['How do I reset my password?','Choose Forgot password on the log-in page. Email delivery must be configured by the operator.'],
      ['Can I change a prediction?','Each market accepts one confirmed prediction per member. It cannot be changed.'],
    ].map(([q,a])=><details className="faq" key={q}><summary>{q}<ChevronDown size={17}/></summary><p>{a}</p></details>)}</section><SupportForm/></div></main>
  if(!doc) return <main id="main" className="simple-form-wrap"><h1>Page not found</h1><a href="/index.html">Return home</a></main>
  return <main id="main" className="public-container info-layout"><div className="info-heading"><div className="public-kicker"><span/> KAWFEE ODDS INFORMATION</div><h1>{doc.title}</h1><p>{doc.intro}</p></div>
    <div className="info-columns"><aside className="info-nav" aria-label="Information pages">{[['/about.html','About'],['/how-it-works.html','How it works'],...policies].map(([href,label])=><a key={href} href={href} aria-current={href==='/'+page+'.html'?'page':undefined}>{label}</a>)}</aside>
      <article className="info-body">{page==='about' && <BirdGallery/>}{doc.sections.map(([title,body])=><section key={title}><h2>{title}</h2><p>{body}</p></section>)}
        {page==='privacy' && <p><a href="https://ndpc.gov.ng/" target="_blank" rel="noreferrer">Nigeria Data Protection Commission ↗</a></p>}
        <a className="inline-link" href="/help.html"><HelpCircle size={16}/> Get help <ArrowRight size={15}/></a>
      </article></div></main>
}
export default function PublicApp() {
  const page=pageName()
  useEffect(()=>{document.title=(page==='welcome'?'Prediction markets':page.replaceAll('-',' ').replace(/^./,c=>c.toUpperCase()))+' — Kawfee Odds'},[page])
  return <div className="public-site"><Header page={page}/>{page==='welcome'?<Welcome/>:page==='login'||page==='signup'?<Auth mode={page}/>:page==='forgot-password'?<Reset/>:<Information page={page}/>}<Footer/></div>
}
