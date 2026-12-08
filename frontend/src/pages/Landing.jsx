import { Activity, ArrowRight, ShieldCheck, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';

function Landing() {
    return (
        <main className="landing-page">
            <header className="landing-nav">
                <Link className="landing-brand" to="/" aria-label="DigitalTrace home">
                    <span className="landing-brand-icon">
                        <ShieldCheck size={23} />
                    </span>
                    <span>DigitalTrace</span>
                </Link>

                <nav aria-label="Account navigation">
                    <Link className="landing-nav-login" to="/login">Log in</Link>
                    <Link className="landing-nav-register" to="/register">
                        Create account
                    </Link>
                </nav>
            </header>

            <section className="landing-hero">
                <span className="landing-eyebrow">
                    <Sparkles size={15} />
                    Your data, decoded
                </span>

                <h1>
                    Understand your
                    <span> digital footprint.</span>
                </h1>

                <p>
                    Turn your browser-history export into clear insights about
                    your visits, habits, and daily rhythms — all in one private
                    dashboard.
                </p>

                <div className="landing-actions">
                    <Link className="landing-primary-action" to="/login">
                        Log in to DigitalTrace
                        <ArrowRight size={18} />
                    </Link>
                    <Link className="landing-secondary-action" to="/register">
                        Create an account
                    </Link>
                </div>

                <div className="landing-promise">
                    <Activity size={18} />
                    <span>Import your history when you’re ready. Your account is never opened automatically.</span>
                </div>
            </section>

            <footer className="landing-footer">
                <ShieldCheck size={16} />
                Private by design. You control every upload.
            </footer>
        </main>
    );
}

export default Landing;
