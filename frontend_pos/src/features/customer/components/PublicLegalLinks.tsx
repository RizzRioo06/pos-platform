import { ArrowUp } from "lucide-react";
import { Link } from "react-router-dom";

export function PublicLegalLinks({ backToTop = false }: { backToTop?: boolean }) {
  return (
    <nav className="home-legal-links" aria-label="Website policies">
      <Link to="/privacy-policy">Privacy Policy</Link>
      <Link to="/terms-of-use">Terms of Use</Link>
      {backToTop && (
        <a href="#top" className="home-back-to-top" aria-label="Back to top" title="Back to top">
          <ArrowUp aria-hidden="true" />
        </a>
      )}
    </nav>
  );
}
