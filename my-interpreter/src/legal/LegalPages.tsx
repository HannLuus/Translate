import { BRAND_COMPANY, BRAND_NAME, SUPPORT_EMAIL } from '../brand';
import { useI18n } from '../i18n';
import { PublicLayout } from '../landing/PublicLayout';

export interface LegalPageProps {
  onNavigate: (path: string) => void;
  isSignedIn?: boolean;
}

function BurmeseSummaryBox({ summary }: { summary: string }) {
  const { lang, t } = useI18n();
  if (lang !== 'my') return null;
  return (
    <div className="pub-legal__summary" lang="my">
      <strong>{t('legalEnglishNotice')}</strong>
      <p>{summary}</p>
    </div>
  );
}

export function PrivacyPage({ onNavigate, isSignedIn }: LegalPageProps) {
  const { t } = useI18n();
  return (
    <PublicLayout onNavigate={onNavigate} isSignedIn={isSignedIn}>
      <article className="pub-container pub-legal">
        <h1>{t('legalPrivacyTitle')}</h1>
        <p className="pub-legal__updated">
          {BRAND_NAME} · Operated by {BRAND_COMPANY} · Updated December 2026
        </p>
        <BurmeseSummaryBox summary={t('legalPrivacySummary')} />
        {/* TODO(Lucas): add Vetro Junction company registration number and business address if required */}

        <h2>1. What we store</h2>
        <ul>
          <li>
            <strong>Account details:</strong> your email address and basic profile preferences
            (such as your selected region).
          </li>
          <li>
            <strong>Meeting text:</strong> the transcript, translation and minutes of your
            meetings are saved in your account automatically, so you can open them again.
          </li>
          <li>
            <strong>Short voice clips (optional):</strong> if you ask the app to name several
            people who shared one computer, we save a clip of up to 9 seconds of each voice with
            that meeting. The clips are deleted when you delete the saved meeting.
          </li>
          <li>
            <strong>Glossary &amp; scenario profiles:</strong> names, terms, and briefing notes you
            add to improve your translations.
          </li>
          <li>
            <strong>Calendar connections (optional):</strong> if you connect Outlook or Google
            Calendar, we only READ your meetings to fill in names, emails and the agenda for the
            meeting you pick. We never change your calendar and you can disconnect at any time.
          </li>
          <li>
            <strong>Forwarded meeting invitations (optional):</strong> if you forward an invitation
            to <code>meetings@vetrojunction.com</code>, we only read the invitation you send us:
            title, time, agenda, names and email addresses. We use it only to prepare YOUR meeting.
            We never email the other attendees and never share or sell the information. We only
            join a meeting when you paste its link and press Start. Delete an invitation in the app any time; unused invitations are deleted
            after 60 days.
          </li>
          <li>
            <strong>Payment &amp; balance records:</strong> hour packs purchased, trial status, and
            remaining minutes.
          </li>
          <li>
            <strong>Company trial verification (optional):</strong> if you apply for the company
            free trial, we store your company name, registration number, phone number, role, and
            DICA certificate. We only use the certificate to stop abuse of the free trial; we do not
            share it, and the certificate file is deleted 180 days after the decision.
          </li>
        </ul>

        <h2>2. Meeting audio and uploaded files</h2>
        <ul>
          <li>
            <strong>Microphone, computer sound and uploaded recordings:</strong> processed to
            produce your text and not kept on our server.
          </li>
          <li>
            <strong>Online meetings joined by the assistant:</strong> our meeting service Recall.ai
            makes a recording with sound and picture and keeps it in its Tokyo region for 5
            days. Then it is deleted automatically. Email us if you want it deleted sooner.
          </li>
          <li>
            <strong>Uploaded documents:</strong> scanned PDFs and photos are processed to generate
            your English Word document and are not retained afterwards.
          </li>
        </ul>

        <h2>3. Third-party processors</h2>
        <p>To deliver transcription, translation, speech, and payments, we send data to:</p>
        <ul>
          <li>
            <strong>Google (Gemini &amp; Speech-to-Text):</strong> transcription, translation,
            document reading, and minutes generation.
          </li>
          <li>
            <strong>ElevenLabs:</strong> speech-to-text transcription for live and recorded audio.
          </li>
<li>
            <strong>Groq:</strong> speech-to-text for English speech (replies and English meetings).
          </li>
          <li>
            <strong>Recall.ai (Tokyo region):</strong> the "Myanmar Meeting Assistant" that joins
            your Zoom, Teams or Google Meet meeting when you press Start, passes each speaker&apos;s audio and the list of attendees to us for translation,
            and keeps a recording as described in section 2. It only joins the
            meeting whose link you give us and leaves when you press Stop.
          </li>
          <li>
            <strong>PayPal &amp; PayFast:</strong> payment processing when you purchase hour packs.
          </li>
          <li>
            <strong>Microsoft (Outlook / Microsoft 365 Calendar):</strong> read-only calendar access
            when you choose to import meeting attendees and agendas.
          </li>
          <li>
            <strong>Google Calendar:</strong> read-only calendar access when you choose to import
            meeting attendees and agendas.
          </li>
        </ul>

        <h2>4. Server location</h2>
        <p>
          Our application and database run on a Hostinger server in Indonesia (Southeast Asia).
        </p>

        <h2>5. Deletion &amp; your rights</h2>
        <p>
          You can delete any saved meeting or forwarded invitation directly inside the app at any
          time (unused forwarded invitations are also deleted automatically after 60 days). Deleting
          a saved meeting does not delete the working text of the assistant, or the Recall.ai
          recording before its 5 days are over; email us to have those deleted too. To
          request full account deletion, email{' '}
          <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> — we delete accounts within 7
          days of request.
        </p>

        <h2>6. Contact</h2>
        <p>
          Questions about privacy? Email{' '}
          <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
        </p>
      </article>
    </PublicLayout>
  );
}

export function TermsPage({ onNavigate, isSignedIn }: LegalPageProps) {
  const { t } = useI18n();
  return (
    <PublicLayout onNavigate={onNavigate} isSignedIn={isSignedIn}>
      <article className="pub-container pub-legal">
        <h1>{t('legalTermsTitle')}</h1>
        <p className="pub-legal__updated">
          {BRAND_NAME} · Operated by {BRAND_COMPANY} · Updated December 2026
        </p>
        <BurmeseSummaryBox summary={t('legalTermsSummary')} />
        {/* TODO(Lucas): add Vetro Junction company registration number and business address if required */}

        <h2>1. AI interpretation, not certified translation</h2>
        <p>
          {BRAND_NAME} uses AI speech recognition and language models. Output is provided to help
          you follow meetings and documents, and is not a certified legal, medical, or official
          translation. Always verify critical decisions with a qualified human interpreter.
        </p>

        <h2>2. Lawful recording &amp; consent</h2>
        <p>
          You must not use {BRAND_NAME} for unlawful recording or surveillance. You are solely
          responsible for obtaining any consent required from the people being recorded or
          interpreted under applicable laws.
        </p>

        <h2>3. One person per account &amp; fair use</h2>
        <p>
          Each account is for a single individual. Sharing login credentials, reselling access, or
          using automated scripts to abuse the free trial or service is not allowed. We may suspend
          or terminate accounts involved in abuse.
        </p>

        <h2>4. Payments &amp; hour validity</h2>
        <p>
          Purchased hour packs are valid for 12 months from the date of purchase. Prices and
          offers may change for future purchases, but existing valid hours in your balance remain
          usable until they expire.
        </p>

        <h2>5. Limitation of liability</h2>
        <p>
          To the maximum extent permitted by law, {BRAND_COMPANY} provides the service &ldquo;as
          is&rdquo; and our total liability for any claim related to the service is limited to the
          amount you paid to us in the 12 months before the claim.
        </p>

        <h2>6. Contact</h2>
        <p>
          Questions about these terms? Email{' '}
          <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
        </p>
      </article>
    </PublicLayout>
  );
}

export function RefundPage({ onNavigate, isSignedIn }: LegalPageProps) {
  const { t } = useI18n();
  return (
    <PublicLayout onNavigate={onNavigate} isSignedIn={isSignedIn}>
      <article className="pub-container pub-legal">
        <h1>{t('legalRefundTitle')}</h1>
        <p className="pub-legal__updated">
          {BRAND_NAME} · Operated by {BRAND_COMPANY} · Updated December 2026
        </p>
        <BurmeseSummaryBox summary={t('legalRefundSummary')} />
        {/* TODO(Lucas): add Vetro Junction company registration number and business address if required */}

        <h2>1. Free trial</h2>
        <p>
          Registered companies receive 30 free minutes after verifying their DICA company
          registration certificate, with no payment or card required. One free trial per company.
        </p>

        <h2>2. Unused purchased hours</h2>
        <p>
          If you purchase an hour pack and decide not to use it, any <strong>unused</strong>{' '}
          purchased hours are refundable within <strong>14 days</strong> of the purchase date.
        </p>

        <h2>3. Used time</h2>
        <p>
          Minutes or hours that have already been used for live interpretation, recording upload,
          or document translation are not refundable.
        </p>

        <h2>4. How to request a refund</h2>
        <p>
          Email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> from your account email
          address within 14 days of purchase and include your payment reference. We will refund the
          unused portion to your original payment method.
        </p>
      </article>
    </PublicLayout>
  );
}
