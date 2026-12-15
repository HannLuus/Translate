import { PricingSection } from './PricingSection';
import { PublicLayout } from './PublicLayout';

export interface PricingPageProps {
  onNavigate: (path: string) => void;
  isSignedIn?: boolean;
}

export function PricingPage({ onNavigate, isSignedIn }: PricingPageProps) {
  return (
    <PublicLayout onNavigate={onNavigate} isSignedIn={isSignedIn}>
      <PricingSection onNavigate={onNavigate} headingLevel="h1" />

      <section className="pub-section">
        <div className="pub-container">
          <div className="pub-limits">
            <h2 className="pub-limits__title">Before you buy</h2>
            <ul className="pub-limits__list">
              <li>
                Try <strong>30 minutes free</strong> first — added automatically when you confirm your
                email.
              </li>
              <li>
                Minutes are only counted while actively recording/interpreting (or 2 minutes per
                document page).
              </li>
              <li>
                Unused purchased hours are refundable within 14 days of purchase. See our{' '}
                <a
                  href="/refund"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/refund');
                  }}
                >
                  Refund Policy
                </a>
                .
              </li>
            </ul>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
