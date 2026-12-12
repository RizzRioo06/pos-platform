import { useEffect } from "react";
import { deployment } from "../../config/runtime";

export const PUBLIC_SITE_ORIGIN = deployment.publicUrl;
export const PUBLIC_SITE_DESCRIPTION =
  "Discover Burmese food at Ahnyar House in Chiang Rai and Chiang Mai. Explore our menu and featured dishes, find our shops, and get in touch.";

export const WEBSITE_STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  "@id": `${PUBLIC_SITE_ORIGIN}/#website`,
  url: `${PUBLIC_SITE_ORIGIN}/`,
  name: "Ahnyar House",
  alternateName: ["Ahnyarhouse", "Ah Nyar House"],
  inLanguage: "en",
};

interface PublicMetadata {
  title: string;
  description: string;
  path: string;
  noIndex?: boolean;
  structuredData?: Record<string, unknown>;
}

export function usePublicMetadata({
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
      "og:site_name": "Ahnyar House",
      "og:locale": "en_US",
      "og:image": `${PUBLIC_SITE_ORIGIN}/product-placeholder.svg`,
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
  }, [title, description, path, noIndex, structuredJson]);
}
