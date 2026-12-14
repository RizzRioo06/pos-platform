export const siteDocuments = (origin: string, indexing: boolean, shopIds = ["main"]) => {
  const urls = ["/", ...shopIds.map((id) => `/menu?shop=${encodeURIComponent(id)}`)];
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((p) => `<url><loc>${origin}${p.replaceAll("&", "&amp;")}</loc></url>`).join("")}</urlset>\n`;
  const robots = indexing
    ? `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /login\nDisallow: /waiter\nDisallow: /delivery\nDisallow: /customer\nDisallow: /privacy-policy\nDisallow: /terms-of-use\nSitemap: ${origin}/sitemap.xml\n`
    : "User-agent: *\nDisallow: /\n";
  return { "robots.txt": robots, "sitemap.xml": sitemap };
};
