import { BrandImage } from "../../../shared/BrandImage";
import { PRODUCT_IDENTITY } from "../../../config/product";
import {
  Store,
  Package,
  MessageCircle,
  Coffee,
  Mail,
  MapPin,
  ShoppingBag,
  Truck,
  UtensilsCrossed,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { MenuItem } from "../../../types/domain";
import { formatCurrency } from "../../../utils/format";
import {
  getPublicShop,
  loadPublicMenu,
  PUBLIC_MENU_ENABLED,
  publicMenuImageUrl,
  publicDishName,
} from "../publicMenu";
import { usePublicShop, usePublicShops } from "../usePublicShop";
import { getFeaturedDishes } from "../showcase";
import { presentationStyle } from "../../../shared/presentation";
import { storefrontCopy } from "../showcaseCopy";
import { usePublicPrices } from "../usePublicPrices";
import { useShowcaseCarousel } from "../useShowcaseCarousel";
import { ContactIcon } from "../components/ContactIcon";
import { ShopLocator } from "../components/ShopLocator";
import {
  PublicMenuLanguagePicker,
  usePublicMenuLanguage,
} from "../components/PublicMenuLanguagePicker";
import { PublicLegalLinks } from "../components/PublicLegalLinks";
import { usePublicMetadata, websiteStructuredData } from "../publicMetadata";
import "./restaurantHome.css";

const catalogueShop = getPublicShop(null);

function FeaturedPhoto({ item, name, food }: { item: MenuItem; name: string; food: boolean }) {
  const [failed, setFailed] = useState(false);
  const src = publicMenuImageUrl(item.imageUrl, catalogueShop);
  return (
    <div className="home-dish-photo">
      {src && !failed ? (
        <img
          src={src}
          alt={name}
          width="480"
          height="640"
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : food ? (
        <UtensilsCrossed aria-hidden="true" />
      ) : (
        <Package aria-hidden="true" />
      )}
    </div>
  );
}

export function RestaurantHomePage() {
  const profile = usePublicShop(catalogueShop);
  const shops = usePublicShops();
  const menuPath = `/menu?shop=${encodeURIComponent(catalogueShop.id)}`;
  const text = storefrontCopy(profile);
  const food = profile.storefrontPreset === "FOOD";
  const ShopIcon = food ? Coffee : Store;
  const ItemIcon = food ? UtensilsCrossed : Package;
  const ContactIconType = food ? Truck : MessageCircle;
  usePublicMetadata({
    siteName: profile.name,
    imageUrl: profile.heroImageUrl || profile.logoUrl,
    title: `${profile.name} | ${text.shopDetail}`,
    description: text.intro,
    path: "/",
    structuredData: websiteStructuredData(profile.name),
  });
  const { language, changeLanguage } = usePublicMenuLanguage();
  const showPrices = usePublicPrices(catalogueShop);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const featured = useMemo(() => getFeaturedDishes(items), [items]);
  const carousel = useShowcaseCarousel(featured.length);
  const { track, updatePosition } = carousel;

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    void loadPublicMenu(catalogueShop, controller.signal)
      .then((value) => {
        if (active) {
          setItems(value.items);
          setStatus("ready");
        }
      })
      .catch(() => {
        if (active) setStatus("error");
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [attempt]);

  useEffect(() => {
    const target = document.getElementById(window.location.hash.slice(1));
    if (target) target.scrollIntoView();
    else window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  return (
    <div id="top" style={presentationStyle(profile)} className="restaurant-home" lang="en">
      <a className="home-skip" href="#home-main">
        {text.skip}
      </a>
      <header className="home-header home-container">
        <a href="#top" className="home-brand" aria-label={`${profile.name} home`}>
          <BrandImage src={profile.logoUrl} alt="" width="52" height="52" />
          <span>
            {profile.name}
            <small>{text.shopDetail}</small>
          </span>
        </a>
        <nav className="home-nav" aria-label={text.mainNav}>
          <a href="#top" aria-current="page">
            {text.home}
          </a>
          {PUBLIC_MENU_ENABLED && <Link to={menuPath}>{text.menu}</Link>}
          <a href="#shops">{text.shops}</a>
          <a href="#contact">{text.contact}</a>
        </nav>
      </header>

      <main id="home-main">
        <section className="home-hero home-container" aria-labelledby="home-title">
          <div className="home-hero-copy">
            <p className="home-eyebrow home-hero-eyebrow">
              <ShopIcon aria-hidden="true" />
              {text.eyebrow}
            </p>
            <h1 id="home-title">
              {text.title}
              <em>{text.subtitle}</em>
            </h1>
            <p className="home-intro">{text.intro}</p>
            <div className="home-actions">
              {PUBLIC_MENU_ENABLED && (
                <Link to={menuPath} className="home-button home-button-primary">
                  {text.viewMenu}
                </Link>
              )}
              <a href="#shops" className="home-button home-button-outline">
                <MapPin aria-hidden="true" />
                {text.findShops}
              </a>
            </div>
            <p className="home-greeting">Welcome to {profile.name}</p>
          </div>
          <figure className="home-hero-art">
            <div className="home-hero-shape" aria-hidden="true" />
            <BrandImage
              className="home-hero-food"
              src={profile.heroImageUrl}
              fallback={PRODUCT_IDENTITY.coverUrl}
              alt={text.heroDish}
              width="960"
              height="1280"
              fetchPriority="high"
            />
            <figcaption>
              <ItemIcon aria-hidden="true" />
              <span>
                <strong>{text.heroDish}</strong>
                <small>{text.heroDetail}</small>
              </span>
            </figcaption>
          </figure>
        </section>

        <section
          className="home-services home-container"
          aria-label={`${text.dine}, ${text.take}, ${text.deliver}`}
        >
          <article>
            <span className="home-service-icon">
              <ItemIcon aria-hidden="true" />
            </span>
            <div>
              <h2>{text.dine}</h2>
              <p>{text.dineText}</p>
            </div>
          </article>
          <article>
            <span className="home-service-icon">
              <ShoppingBag aria-hidden="true" />
            </span>
            <div>
              <h2>{text.take}</h2>
              <p>{text.takeText}</p>
            </div>
          </article>
          <article>
            <span className="home-service-icon">
              <ContactIconType aria-hidden="true" />
            </span>
            <div>
              <h2>{text.deliver}</h2>
              <p>{text.deliverText}</p>
            </div>
          </article>
        </section>

        <section
          id="popular"
          className="home-menu home-container"
          aria-labelledby="home-popular-title"
        >
          <div className="home-section-top">
            <div className="home-section-heading">
              <p className="home-eyebrow">{text.popularLabel}</p>
              <h2 id="home-popular-title">{text.popularTitle}</h2>
              <p>{text.popularText}</p>
            </div>
            <PublicMenuLanguagePicker language={language} onChange={changeLanguage} />
          </div>
          {status === "loading" && (
            <div className="home-menu-message" role="status">
              {text.loading}
            </div>
          )}
          {status === "error" && (
            <div className="home-menu-message" role="alert">
              <p>{text.error}</p>
              <button
                className="home-button home-button-outline"
                onClick={() => {
                  setStatus("loading");
                  setAttempt((value) => value + 1);
                }}
              >
                {text.retry}
              </button>
            </div>
          )}
          {status === "ready" && featured.length === 0 && (
            <p className="home-menu-message">{text.empty}</p>
          )}
          {!carousel.reducedMotion && (
            <button
              className="home-carousel-accessible-control"
              aria-label={carousel.playing ? text.pauseCarousel : text.playCarousel}
              aria-pressed={!carousel.playing}
              aria-controls="home-featured-track"
              onClick={() => carousel.setPlaying(!carousel.playing)}
            >
              {carousel.playing ? text.pauseCarousel : text.playCarousel}
            </button>
          )}
          <div
            ref={track}
            id="home-featured-track"
            className="home-dish-carousel"
            role="region"
            aria-label={text.featured}
            tabIndex={0}
            onScroll={updatePosition}
            onMouseEnter={() => carousel.setHovered(true)}
            onMouseLeave={() => carousel.setHovered(false)}
            onFocusCapture={() => carousel.setFocused(true)}
            onBlurCapture={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) carousel.setFocused(false);
            }}
            onPointerDown={carousel.onPointerDown}
            onPointerMove={carousel.onPointerMove}
            onPointerUp={carousel.onPointerUp}
            onPointerCancel={carousel.onPointerCancel}
            onClickCapture={carousel.onClickCapture}
            onDragStart={(event) => event.preventDefault()}
            onKeyDown={(event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                event.preventDefault();
                carousel.setPlaying(false);
                carousel.move(event.key === "ArrowRight" ? 1 : -1);
              }
            }}
          >
            {featured.map((item) => {
              const name = publicDishName(item, language, food ? "Dish" : "Item");
              const content = (
                <>
                  <FeaturedPhoto food={food} item={item} name={name.text} />
                  <div className="home-dish-copy">
                    <h3 lang={name.lang}>{name.text}</h3>
                    {showPrices && <strong>{formatCurrency(Number(item.price))}</strong>}
                  </div>
                </>
              );
              return PUBLIC_MENU_ENABLED ? (
                <Link
                  key={item.id}
                  className="home-dish"
                  to={`${menuPath}&dish=${encodeURIComponent(item.id)}`}
                  aria-label={`${text.viewDetails}: ${name.text}`}
                >
                  {content}
                </Link>
              ) : (
                <article key={item.id} className="home-dish">
                  {content}
                </article>
              );
            })}
          </div>
          {PUBLIC_MENU_ENABLED && (
            <div className="home-menu-bottom">
              <Link to={menuPath} className="home-text-link">
                {text.viewMenu}
              </Link>
            </div>
          )}
        </section>

        <section id="shops" className="home-shops" aria-labelledby="home-shops-title">
          <div className="home-container">
            <div className="home-section-heading">
              <p className="home-eyebrow">{text.shopsLabel}</p>
              <h2 id="home-shops-title">{text.shopsTitle}</h2>
              <p>{text.shopsText}</p>
            </div>
            <ShopLocator shops={shops} />
          </div>
        </section>
      </main>

      <footer id="contact" className="home-footer">
        <div className="home-container">
          <div className="home-footer-grid">
            <div className="home-footer-about">
              <a href="#top" className="home-footer-brand">
                <BrandImage
                  src={profile.logoUrl}
                  alt=""
                  width="54"
                  height="54"
                />
                <span>
                  {profile.name}
                  <small>{text.shopDetail}</small>
                </span>
              </a>
              <p>{text.footerText}</p>
            </div>
            <nav className="home-footer-explore" aria-label={text.exploreLabel}>
              <h2>{text.exploreLabel}</h2>
              <a href="#top">{text.home}</a>
              {PUBLIC_MENU_ENABLED && <Link to={menuPath}>{text.menu}</Link>}
              <a href="#popular">{text.featured}</a>
              <a href="#shops">{text.shops}</a>
            </nav>
            <section className="home-footer-support" aria-label={text.websiteSupport}>
              <h2>{text.websiteSupport}</h2>
              <p className="home-support-email">
                <Mail aria-hidden="true" />
                {profile.email ? (
                  <a href={`mailto:${profile.email}`}>{profile.email}</a>
                ) : (
                  <span>{text.supportEmailPlaceholder}</span>
                )}
              </p>
            </section>
            <div className="home-footer-shops">
              {shops.map((shop) => (
                <section
                  key={shop.id}
                  className="home-footer-shop"
                  aria-label={`${shop.label} · ${text.contact}`}
                >
                  <h2>{shop.label}</h2>
                  <div className="home-contact-icons">
                    <ContactIcon
                      kind="phone"
                      label={`${shop.label} · ${text.call}`}
                      detail={shop.phone}
                      href={shop.phone ? `tel:${shop.phone}` : undefined}
                      tapHint={text.tapContact}
                    />
                    <ContactIcon
                      kind="facebook"
                      label={`${shop.label} · ${text.facebook}`}
                      detail={shop.facebookUrl.replace("https://www.", "")}
                      href={shop.facebookUrl || undefined}
                      tapHint={text.tapContact}
                    />
                    <ContactIcon
                      kind="googlemaps"
                      label={`${shop.label} · Google Maps`}
                      detail={`${shop.name} · ${shop.label}`}
                      href={shop.mapUrl || undefined}
                      tapHint={text.tapContact}
                    />
                    <ContactIcon
                      kind="line"
                      label={`${shop.label} · LINE`}
                      detail={shop.lineId || text.soon}
                      href={
                        shop.lineId
                          ? `https://line.me/R/ti/p/${encodeURIComponent(shop.lineId)}`
                          : undefined
                      }
                      tapHint={text.tapContact}
                    />
                  </div>
                </section>
              ))}
            </div>
          </div>
          <div className="home-footer-bottom">
            <p>
              © {new Date().getFullYear()} {profile.name}. {text.rights}
            </p>
            <PublicLegalLinks backToTop />
          </div>
        </div>
      </footer>
    </div>
  );
}
