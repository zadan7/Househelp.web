import React, { useEffect, useState } from 'react';
import './LandingPage.web.css';

const APP_DOWNLOAD_URL = 'https://expo.dev/artifacts/eas/qYgC-PRM0w8WLm4tpCNb7zRvp6IDUGDx4ewFtmNRkSc.apk';

const DownloadLink = ({ className, children }) => (
  <a className={className} href={APP_DOWNLOAD_URL} aria-label="Download the Househelp.ng Android app">
    {children}
  </a>
);

function Home({ navigation }) {
  const [installPrompt, setInstallPrompt] = useState(null);

  useEffect(() => {
    const captureInstallPrompt = (event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    window.addEventListener('beforeinstallprompt', captureInstallPrompt);
    return () => window.removeEventListener('beforeinstallprompt', captureInstallPrompt);
  }, []);

  const installWebApp = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    setInstallPrompt(null);
  };

  return (
    <div className="househelp-page" id="top">
      <header className="site-header">
        <a className="site-brand" href="#top" aria-label="Househelp.ng home">
          <img className="brand-logo" src="/logo-mark.png" alt="" aria-hidden="true" />
          <span>Househelp<span className="brand-suffix">.ng</span></span>
        </a>
        <nav className="site-nav" aria-label="Main navigation">
          <a href="#get-started">Find help</a>
          <a href="#get-started">Find work</a>
          <button type="button" onClick={() => navigation.navigate('Signup')}>Get started</button>
          {installPrompt ? <button className="nav-install" type="button" onClick={installWebApp}>Install</button> : null}
          <DownloadLink className="nav-download">Get the app <span aria-hidden="true">↓</span></DownloadLink>
        </nav>
      </header>

      <main>
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <p className="eyebrow">Home support for families. Paid work for househelps.</p>
            <h1 id="hero-title">A little help at home can go a long way.</h1>
            <p className="hero-intro">
              Find help for your home or sign up for household work. Househelps
              may earn &#8358;100,000–&#8358;250,000 monthly completing chores.
              Actual earnings vary by location, availability, and jobs completed.
            </p>
            <div className="hero-actions">
              <button className="button button-primary" type="button" onClick={() => navigation.navigate('Request')}>
                Find help for your home <span aria-hidden="true">↗</span>
              </button>
              <button className="button button-secondary" type="button" onClick={() => navigation.navigate('HSignup')}>
                Earn with Househelp.ng
              </button>
            </div>
            <div className="download-note">
              <span className="download-icon" aria-hidden="true">↓</span>
              <div><strong>One app, two ways to get started</strong><span>Find household help or look for paid chores</span></div>
              <DownloadLink>Download</DownloadLink>
            </div>
          </div>

          <div className="app-art" aria-label="Househelp.ng app preview">
            <div className="art-topline">
              <span>HOUSEHELP.NG</span>
              <span className="availability"><i aria-hidden="true" />Made for everyday life</span>
            </div>
            <div className="app-preview">
              <div className="preview-brand">
                <img className="preview-logo" src="/logo-mark.png" alt="" aria-hidden="true" />
                <div><strong>Househelp.ng</strong><span>Home support and paid work.</span></div>
              </div>
              <p className="preview-heading">What brings you here?</p>
              <button className="preview-row" type="button" onClick={() => navigation.navigate('Request')}>
                <span>01</span><strong>I need help at home</strong><b aria-hidden="true">↗</b>
              </button>
              <button className="preview-row" type="button" onClick={() => navigation.navigate('HSignup')}>
                <span>02</span><strong>I want to earn doing chores</strong><b aria-hidden="true">↗</b>
              </button>
              <div className="preview-footer"><span>Home help, made human.</span><span>NG</span></div>
            </div>
            <p className="art-caption">One place for home support and new opportunities.</p>
          </div>
        </section>

        <section className="steps" id="how-it-works">
          <div className="section-heading"><p className="eyebrow">A clearer way to get started</p><h2>Start with what you need.</h2></div>
          <div className="step-list">
            <article className="step"><span className="step-number">01</span><h3>Choose your path</h3><p>Book help for your home or join as a househelp.</p></article>
            <article className="step"><span className="step-number">02</span><h3>Share the details</h3><p>Share what kind of home support or household work you need.</p></article>
            <article className="step"><span className="step-number">03</span><h3>Take the next step</h3><p>Get started online or download the Househelp.ng Android app.</p></article>
          </div>
        </section>

        <section className="audiences" id="get-started">
          <article className="audience audience-home">
            <p className="eyebrow">For households</p><h2>More time for the things that matter.</h2>
            <p>Tell us what kind of help your home needs and start a request online.</p>
            <button className="text-link" type="button" onClick={() => navigation.navigate('Request')}>Request househelp <span aria-hidden="true">→</span></button>
          </article>
          <article className="audience audience-work">
            <p className="eyebrow">For househelps</p><h2>Earn &#8358;100,000–&#8358;250,000 monthly.</h2>
            <p>Complete household chores and build your work opportunities. Earnings vary by location, availability, and completed jobs; they are not guaranteed.</p>
            <button className="text-link" type="button" onClick={() => navigation.navigate('HSignup')}>Sign up as a househelp <span aria-hidden="true">→</span></button>
          </article>
        </section>

        <section className="app-cta" id="download">
          <div><p className="eyebrow">Househelp.ng for Android</p><h2>Find help. Find household work.</h2><p>Download the app and choose the path that fits you.</p></div>
          <DownloadLink className="button button-light">Download the Android app <span aria-hidden="true">↓</span></DownloadLink>
        </section>
      </main>

      <footer className="site-footer">
        <a className="footer-brand" href="#top" aria-label="Househelp.ng home"><img className="brand-logo" src="/logo-mark.png" alt="" aria-hidden="true" /><span>Househelp.ng</span></a>
        <p>Connecting homes and people ready to help.</p>
        <span>© {new Date().getFullYear()} Househelp.ng</span>
      </footer>
    </div>
  );
}

export { Home };