import { useEffect } from "react";
import { PRODUCT_IDENTITY } from "../../config/product";
import { deployment } from "../../config/runtime";

export const PUBLIC_SITE_ORIGIN = deployment.publicUrl;
export const PUBLIC_SITE_DESCRIPTION =
  "Browse the catalog and find shop contact details.";

export const websiteStructuredData = (name: string) => ({
  "@context": "https://schema.org",
  "@type": "WebSite",
  "@id": `${PUBLIC_SITE_ORIGIN}/#website`,
  url: `${PUBLIC_SITE_ORIGIN}/`,
  name,
  inLanguage: "en",
});

interface PublicMetadata {
  siteName?: string;
  imageUrl?: string | null;
  title: string;
  description: string;
  path: string;
  noIndex?: boolean;
  structuredData?: Record<string, unknown>;
}

export function usePublicMetadata({
  siteName = "Your shop",
  imageUrl,
  title,
  description,
  path,
  noIndex = false,
  structuredData,
}: PublicMetadata) {
  const structuredJson = structuredData ? JSON.stringify(structuredData) : "";
  useEffect(() => {
    const cleanups: (() => void)[] = [];
    const previousTitle = document.title;
    document.title = title;
    const setHeadValue = (
      tag: "meta" | "link",
      key: string,
      value: string,
      attribute: string,
      content: string,
    ) => {
      const existing = document.head.querySelector<HTMLElement>(`${tag}[${key}="${value}"]`);
      const element = existing ?? document.createElement(tag);
      const previous = element.getAttribute(attribute);
      element.setAttribute(key, value);
      element.setAttribute(attribute, content);
      if (!existing) document.head.append(element);
      cleanups.push(() => {
        if (!existing) element.remove();
        else if (previous === null) element.removeAttribute(attribute);
        else element.setAttribute(attribute, previous);
      });
    };
    const canonical = new URL(path, PUBLIC_SITE_ORIGIN).href;
    setHeadValue("meta", "name", "description", "content", description);
    setHeadValue(
      "meta",
      "name",
      "robots",
      "content",
      noIndex || !deployment.publicIndexing ? "noindex, follow" : "index, follow",
    );
    setHeadValue("link", "rel", "canonical", "href", canonical);
    for (const [property, content] of Object.entries({
      "og:title": title,
      "og:description": description,
      "og:url": canonical,
      "og:type": "website",
      "og:site_name": siteName,
      "og:locale": "en_US",
      "og:image": imageUrl || `${PUBLIC_SITE_ORIGIN}${PRODUCT_IDENTITY.logoUrl}`,
    }))
      setHeadValue("meta", "property", property, "content", content);
    setHeadValue("meta", "name", "twitter:card", "content", "summary");
    if (structuredJson) {
      const script = document.createElement("script");
      script.type = "application/ld+json";
      script.dataset.publicWebsite = "true";
      script.textContent = structuredJson;
      document.head.append(script);
      cleanups.push(() => script.remove());
    }
    return () => {
      document.title = previousTitle;
      cleanups.reverse().forEach((cleanup) => cleanup());
    };
  }, [title, description, path, noIndex, structuredJson, siteName, imageUrl]);
}
