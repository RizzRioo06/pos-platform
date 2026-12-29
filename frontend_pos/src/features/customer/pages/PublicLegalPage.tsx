import { BrandImage } from "../../../shared/BrandImage";
import { useEffect } from "react";
import { Link } from "react-router-dom";
import { usePublicShop, usePublicShops } from "../usePublicShop";
import { usePublicMetadata } from "../publicMetadata";
import { PublicLegalLinks } from "../components/PublicLegalLinks";
import "./restaurantHome.css";
import "./publicLegal.css";

export type PublicLegalKind = "privacy" | "terms";

// Operator names/addresses and retention periods have not yet been confirmed by
// the owner. These drafts are excluded from the sitemap and marked noindex.
export const LEGAL_REVIEW_REQUIRED = true;
const UPDATED_DATE = "12 December 2026";

function ShopContacts() {
  const shops = usePublicShops();
  return (
    <ul className="public-legal-contacts">
      {shops.map((shop) => (
        <li key={shop.id}>
          <strong>
            {shop.name} · {shop.label}
          </strong>
          {shop.phone && <a href={`tel:${shop.phone}`}>{shop.phone}</a>}
          {shop.email && <a href={`mailto:${shop.email}`}>{shop.email}</a>}
          {shop.address && <p>{shop.address}</p>}
          {shop.facebookUrl && (
            <a href={shop.facebookUrl} target="_blank" rel="noopener noreferrer">
              Facebook
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

function PrivacyContent() {
  return (
    <>
      <section id="privacy-scope">
        <h2>1. Who this notice covers</h2>
        <p>
          This draft describes the shop website, public menu and existing restaurant ordering pages
          for the configured shop. Browsing the showcase does not place an order. The restaurant
          operators’ legal names and postal addresses must be confirmed before this notice becomes
          effective.
        </p>
        <p>
          For questions about your information, contact the relevant shop using the details below.
          The Website support email is not available yet.
        </p>
        <ShopContacts />
      </section>
      <section id="privacy-information">
        <h2>2. Information handled by the website</h2>
        <ul>
          <li>
            <strong>Browsing and technical information:</strong> requests to the website and its
            hosting services can include an IP address, browser information, requested page, time
            and error details.
          </li>
          <li>
            <strong>Order information:</strong> when you use the separate ordering pages, this can
            include your name, phone number, delivery address or location instructions, table or
            session reference, dishes, customizations, order notes and payment or receipt records
            relevant to the order.
          </li>
          <li>
            <strong>Browser storage:</strong> the ordering system keeps cart drafts, pending
            submissions, session details and preferences in your browser so that you can continue
            using the service and avoid duplicate submissions.
          </li>
          <li>
            <strong>Messages you choose to send:</strong> if you contact a shop by phone, Facebook
            or LINE, the information you provide is also handled through that service.
          </li>
        </ul>
      </section>
      <section id="privacy-purpose">
        <h2>3. Why information is used</h2>
        <p>
          Information is used to display the website and menu, respond to enquiries, process and
          fulfil orders, provide receipts, resolve order issues, protect the service and maintain
          records where required by applicable law. Data used for an order or requested service may
          be necessary to carry out that request; security and legal recordkeeping may have other
          lawful grounds.
        </p>
        <p>
          The operators must confirm the applicable purposes and legal grounds for each use before
          finalizing this notice. If a future feature needs consent, its purpose and choices should
          be explained when the information is collected.
        </p>
      </section>
      <section id="privacy-services">
        <h2>4. Services and disclosures</h2>
        <p>
          The website relies on hosting, database and technical services to operate. Relevant
          restaurant staff handle the orders and enquiries assigned to their shop. The operators
          must confirm any additional recipients, delivery partners and international transfers
          before this notice becomes effective.
        </p>
        <p>
          Embedded Google Maps loads content from Google. Facebook, LINE and other external links
          open services with their own privacy practices. Review those services’ notices when using
          them.
        </p>
        <p>
          <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">
            Google Privacy Policy
          </a>
        </p>
      </section>
      <section id="privacy-retention">
        <h2>5. Storage and retention — pending confirmation</h2>
        <p>
          The retention periods for order records, technical logs, backups and related customer
          information have not yet been decided. This draft does not promise a deletion deadline.
          The operators need to document the periods or criteria, including any legal recordkeeping
          requirements, before publishing a final notice.
        </p>
        <p>
          Browser storage follows the app’s session rules and your browser settings. An expired
          session does not necessarily mean every stored copy has been deleted. Clearing site
          storage can remove an unfinished order or saved details.
        </p>
      </section>
      <section id="privacy-rights">
        <h2>6. Your rights and requests</h2>
        <p>
          Depending on applicable law and the circumstances, you may have rights to access or obtain
          a copy of your information, correct it, request deletion, object to or restrict its use,
          request portability, or withdraw consent where the processing relies on consent. Some
          requests are subject to legal exceptions and identity verification.
        </p>
        <p>
          Contact the shop that handled your order or enquiry to make a request. You may also have a
          right to complain to Thailand’s Personal Data Protection Committee.
        </p>
      </section>
      <section id="privacy-changes">
        <h2>7. Changes to this notice</h2>
        <p>
          The date above identifies this draft. A final version should state its effective date and
          be updated when the website’s data practices change. Feedback and review features are
          deferred and are not covered as an active collection feature in this draft.
        </p>
      </section>
    </>
  );
}

function TermsContent() {
  return (
    <>
      <section id="terms-purpose">
        <h2>1. About the website</h2>
        <p>
          The shop homepage and public menu introduce our food, drinks and shop locations at the
          configured shop. They are for browsing and do not submit an order. The website also has
          separate existing restaurant ordering pages.
        </p>
        <p>
          The operators’ legal details and the final effective date are pending confirmation. This
          page is a draft for review.
        </p>
      </section>
      <section id="terms-menu">
        <h2>2. Menu information and photos</h2>
        <p>
          Dishes, prices, ingredients, portions and availability can vary by shop and change over
          time. Photos show food presentation and may differ from the dish served. Confirm current
          details with the relevant shop before placing an order.
        </p>
        <p>
          Ask the shop directly about ingredients, allergens and dietary requirements. A menu photo
          or description is not a complete ingredient or allergen statement.
        </p>
      </section>
      <section id="terms-orders">
        <h2>3. Orders and shop policies</h2>
        <p>
          Viewing a dish or opening its details does not reserve it or create an order. For orders
          made through an ordering page or directly with a shop, check the details, charges and
          fulfilment arrangements presented for that order.
        </p>
        <p>
          These website-use terms do not establish new cancellation, refund or delivery policies.
          Any such policies must be confirmed by the relevant shop and must respect applicable
          consumer rights.
        </p>
      </section>
      <section id="terms-content">
        <h2>4. Website content and reasonable use</h2>
        <p>
          Branding, photos and other content may belong to this shop or their respective owners.
          Reuse should respect the rights of those owners and any permissions provided by applicable
          law.
        </p>
        <p>
          Use the website lawfully. Do not attempt unauthorized access, interfere with the service
          or misuse other people’s information.
        </p>
      </section>
      <section id="terms-links">
        <h2>5. External services</h2>
        <p>
          Google Maps, Facebook, LINE and other linked services operate under their own terms and
          privacy notices. Their availability and content can change independently of this website.
        </p>
      </section>
      <section id="terms-rights">
        <h2>6. Updates and your rights</h2>
        <p>
          The website and these terms may be updated to reflect changes to the service. Material
          changes should be explained with an updated date. Nothing in these terms is intended to
          remove rights or remedies available under applicable consumer or data protection law.
        </p>
      </section>
      <section id="terms-contact">
        <h2>7. Contact the relevant shop</h2>
        <p>Contact the relevant shop for questions about menu information or these terms.</p>
        <ShopContacts />
        <p>
          For details about personal information, see our{" "}
          <Link to="/privacy-policy">Privacy Policy draft</Link>.
        </p>
      </section>
    </>
  );
}

export function PublicLegalPage({ kind }: { kind: PublicLegalKind }) {
  const profile = usePublicShop();
  const privacy = kind === "privacy";
  const title = privacy ? "Privacy Policy" : "Terms of Use";
  usePublicMetadata({
    siteName: profile.name,
    imageUrl: profile.logoUrl,
    title: `${title}${LEGAL_REVIEW_REQUIRED ? " — Draft" : ""} | ${profile.name}`,
    description: privacy
      ? "How the shop website and ordering pages handle personal information. Draft pending operator and retention details."
      : "Website-use terms for the shop showcase and public menu. Draft pending owner review.",
    path: privacy ? "/privacy-policy" : "/terms-of-use",
    noIndex: LEGAL_REVIEW_REQUIRED,
  });
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [kind]);
  return (
    <div className="restaurant-home public-legal-page" lang="en" id="top">
      <a className="home-skip" href="#legal-main">
        Skip to content
      </a>
      <header className="home-header home-container">
        <Link to="/#top" className="home-brand">
          <BrandImage src={profile.logoUrl} alt="" width="52" height="52" />
          <span>
            {profile.name}
            <small>Food &amp; drinks</small>
          </span>
        </Link>
        <Link to="/#top" className="public-legal-home">
          Back to home
        </Link>
      </header>
      <main id="legal-main" className="public-legal-content">
        <p className="home-eyebrow">{profile.name} · Website information</p>
        <h1>{title}</h1>
        <p className="public-legal-date">Draft updated {UPDATED_DATE}</p>
        {LEGAL_REVIEW_REQUIRED && (
          <aside className="public-legal-draft" role="note">
            <strong>Draft — not yet effective</strong>
            <p>
              Legal operator details and data retention periods are awaiting confirmation. This page
              is provided for review before a final policy is published.
            </p>
          </aside>
        )}
        <article>{privacy ? <PrivacyContent /> : <TermsContent />}</article>
      </main>
      <footer className="home-footer home-container public-legal-footer">
        <div className="home-footer-bottom">
          <p>
            © {new Date().getFullYear()} {profile.name}.
          </p>
          <PublicLegalLinks backToTop />
        </div>
      </footer>
    </div>
  );
}
