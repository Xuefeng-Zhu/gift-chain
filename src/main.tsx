import { createRoot } from 'react-dom/client'
import { ArrowDown, ArrowRight, Check, CircleHelp, Gift, Link2, Plus, Sparkles } from 'lucide-react'
import '@fontsource-variable/jost'
import { ChainPage } from './chain-page.tsx'
import { CreatePage } from './create-page.tsx'
import { useChain } from './live.ts'
import { Ring, sampleLinks } from './ring.tsx'
import './styles.css'

export function Brand() {
  return <a className="brand" href="/" aria-label="Gift Chain home"><span className="brand-mark"><Gift size={19} strokeWidth={1.8} /></span>Gift Chain</a>
}

function Header({ landing }: { landing: boolean }) {
  return <header className="site-header"><div className="shell header-inner">
    <Brand />
    <nav aria-label="Main navigation">
      <a className="nav-how" href={landing ? '#how-it-works' : '/#how-it-works'}>How it works</a>
      <a className="button button-small button-outline" href="/create"><Plus size={16} /> Start a chain</a>
    </nav>
  </div></header>
}

const steps = [
  { title: 'Start with a wish', text: 'Pick a gift format and price cap, then share your first wish and invite people to the chain.', Icon: Sparkles },
  { title: 'Give to get in', text: 'Grant the latest wish. Once the recipient confirms, your own wish slot opens for the next giver.', Icon: Gift },
  { title: 'Close the circle', text: 'When the host closes the chain, they gift the last person to bring it full circle.', Icon: Link2 },
]

function Landing() {
  const { chain, connected, transit, reactions } = useChain('demo', true)
  const complete = chain?.status === 'complete'
  const open = !chain || chain.status === 'open'
  const spot = !chain || chain.spot === 'available' ? 'available' : chain.spot === 'unlocked' ? 'unlocked' : 'locked'
  return <main id="main" className="shell landing">
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-copy">
        <p className="eyebrow hero-kicker"><Sparkles size={15} /> THE PAY-IT-FORWARD GIFT RING</p>
        <h1 id="hero-title">A little good<br /><em>goes around.</em></h1>
        <p className="hero-description">Give someone the gift they wished for. Once they confirm it, you get to make a wish of your own.</p>
        <div className="hero-actions">
          <a className="button button-primary" href="/chain/demo">{complete ? 'See the demo replay' : 'Join the demo chain'} <ArrowRight size={18} /></a>
          <a className="button button-outline" href="/create">Start a chain <Plus size={17} /></a>
        </div>
        <p className="hero-note"><Check size={15} /> Free to try <span aria-hidden="true">·</span> No account needed</p>
      </div>
      <div className="ring-panel hero-ring">
        <div className="ring-panel-top">
          <span className="ring-badge"><i className={connected ? 'dot dot-live' : 'dot'} /> {connected ? 'Live demo' : 'Demo chain'}</span>
          <span className="ring-meta">DIGITAL <b aria-hidden="true">/</b> $0 LIMIT</span>
        </div>
        <Ring links={chain?.links ?? sampleLinks} spot={spot} complete={complete} open={open}
          flight={transit && { event: transit.event, id: transit.version, duration: 1600 }} reactions={reactions} />
        <div className="ring-panel-bottom">
          <span><i className="legend-dot legend-confirmed" /> Confirmed</span>
          {!complete && <span><i className="legend-dot legend-current" /> Current wish</span>}
          {open && <span><i className="legend-dot legend-next" /> {spot === 'available' ? 'Next spot' : spot === 'unlocked' ? 'Wish unlocked' : 'Wish locked'}</span>}
        </div>
        {transit && <p className="ring-status" role="status">Gift in transit · {transit.fromName} to {transit.toName}</p>}
      </div>
    </section>
    <section id="how-it-works" className="how" aria-labelledby="how-title">
      <div className="how-heading"><div className="how-label"><span><ArrowDown size={15} /></span><h2 id="how-title">How it works</h2></div></div>
      <div className="step-grid">
        {steps.map(({ title, text, Icon }, index) => <article className="step" key={title}>
          <div className={`step-icon step-icon-${index}`}><Icon size={22} strokeWidth={1.7} /></div>
          <h3>{title}</h3><p>{text}</p>
        </article>)}
      </div>
    </section>
  </main>
}

function Footer() {
  return <footer className="site-footer"><div className="shell footer-inner">
    <Brand /><span>Built for Netlify Unwrapped</span>
    <a href="/#how-it-works"><CircleHelp size={15} /> How it works</a>
  </div></footer>
}

const path = location.pathname.replace(/\/$/, '') || '/'
const chainPath = path.match(/^\/chain\/(demo|gc-[a-f0-9]{24})$/)
if (path === '/create') document.title = 'Start a chain · Gift Chain'
else if (path !== '/' && !chainPath) document.title = 'Page not found · Gift Chain'

function App() {
  return <>
    <a className="skip-link" href="#main">Skip to content</a>
    <Header landing={path === '/'} />
    {chainPath ? <ChainPage id={chainPath[1]} /> : path === '/create' ? <CreatePage /> : path === '/' ? <Landing /> :
      <main id="main" className="shell empty-page"><section className="paper empty-card">
        <span className="page-icon"><Link2 size={25} /></span>
        <h1>Page not found</h1><p>Check the address or return to Gift Chain.</p>
        <a className="button button-outline" href="/">Back to Gift Chain</a>
      </section></main>}
    <Footer />
  </>
}

createRoot(document.getElementById('root')!).render(<App />)
