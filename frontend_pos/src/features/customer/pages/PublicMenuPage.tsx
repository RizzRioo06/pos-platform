import { BrandImage } from "../../../shared/BrandImage";
import {
  presentationStyle,
  storefrontPresets,
  type StorefrontPreset,
} from "../../../shared/presentation";
import { usePublicShop } from "../usePublicShop";
import * as Dialog from "@radix-ui/react-dialog";
import { Search, Package, UtensilsCrossed, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { CustomerMenuResponse } from "../../../api/customerMenuApi";
import type { MenuItem } from "../../../types/domain";
import { formatCurrency } from "../../../utils/format";
import {
  getPublicShop,
  loadPublicMenu,
  PUBLIC_SHOPS,
  publicMenuImageUrl,
  publicDishName,
  publicDishDescription,
  type PublicMenuLanguage,
  type PublicShop,
} from "../publicMenu";
import { usePublicPrices } from "../usePublicPrices";
import {
  PublicMenuLanguagePicker,
  usePublicMenuLanguage,
} from "../components/PublicMenuLanguagePicker";
import { PublicLegalLinks } from "../components/PublicLegalLinks";
import { usePublicMetadata } from "../publicMetadata";
import "./restaurantHome.css";
import "./publicMenu.css";

const foodText = {
  title: "Our menu",
  home: "Back to home",
  shop: "Choose a shop",
  intro: "Take a look around. Find something you love.",
  browse: "Explore our food and drinks, one dish at a time.",
  all: "All dishes",
  search: "Search the menu",
  loading: "Loading the menu…",
  error: "This shop’s menu is unavailable right now. Please try again.",
  retry: "Try again",
  empty: "No dishes to show right now.",
  noResults: "No dishes match your search.",
  clear: "Clear filters",
  close: "Close details",
  priceNote: "Prices shown are for this shop.",
  category: "Menu categories",
  view: "View details",
};

function catalogCopy(preset: StorefrontPreset) {
  if (preset === "FOOD")
    return { ...foodText, singular: "dish", plural: "dishes", section: "Menu", fallback: "Dish" };
  const section = storefrontPresets[preset].catalog;
  const singular = storefrontPresets[preset].item.toLowerCase();
  const plural = singular + "s";
  return {
    ...foodText,
    section,
    singular,
    plural,
    fallback: storefrontPresets[preset].item,
    title: section,
    browse: "Browse our selection by category.",
    all: "All " + plural,
    search: "Search " + plural,
    loading: "Loading " + plural + "…",
    error: "Our selection is unavailable right now. Please try again.",
    empty: "No " + plural + " to show right now.",
    noResults: "No " + plural + " match your search.",
    category: "Categories",
  };
}

const MENU_PAGE_SIZE = 12;

function DishImage({
  item,
  shop,
  name,
  food,
  large = false,
}: {
  item: MenuItem;
  shop: PublicShop;
  name: string;
  food: boolean;
  large?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const src = publicMenuImageUrl(item.imageUrl, shop);
  return (
    <div className={`public-dish-image${large ? " public-dish-image-large" : ""}`}>
      {src && !failed ? (
        <img
          src={src}
          alt={name}
          width="640"
          height="480"
          loading={large ? "eager" : "lazy"}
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

function ShopMenu({
  profile,
  shop,
  dishId,
  language,
}: {
  shop: PublicShop;
  profile: PublicShop;
  dishId: string | null;
  language: PublicMenuLanguage;
}) {
  const text = catalogCopy(profile.storefrontPreset ?? "SHOP");
  const food = profile.storefrontPreset === "FOOD";
  const showPrices = usePublicPrices(shop);
  const [menu, setMenu] = useState<CustomerMenuResponse | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<MenuItem | null>(null);
  const [page, setPage] = useState(1);
  const results = useRef<HTMLElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    let active = true;
    void loadPublicMenu(shop, controller.signal)
      .then((value) => {
        if (!active) return;
        setMenu(value);
        if (dishId) {
          const index = value.items.findIndex((item) => item.id === dishId);
          setSelected(value.items[index] ?? null);
          if (index >= 0) setPage(Math.floor(index / MENU_PAGE_SIZE) + 1);
        }
        setStatus("ready");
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
  }, [shop, attempt, dishId]);

  const items = menu?.items.filter((item) => item.isActive !== false) ?? [];
  const needle = query.trim().normalize().toLocaleLowerCase();
  const visible = items.filter(
    (item) =>
      (!category || item.categoryId === category) &&
      (!needle ||
        [publicDishName(item, language, text.fallback), publicDishDescription(item, language)].some(
          ({ text }) => text.normalize().toLocaleLowerCase().includes(needle),
        )),
  );
  const categories =
    menu?.categories.filter((entry) => items.some((item) => item.categoryId === entry.id)) ?? [];
  const selectedName = selected && publicDishName(selected, language, text.fallback);
  const selectedDescription = selected && publicDishDescription(selected, language);
  const pageCount = Math.max(1, Math.ceil(visible.length / MENU_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * MENU_PAGE_SIZE;
  const pageItems = visible.slice(start, start + MENU_PAGE_SIZE);
  const windowStart = Math.max(1, Math.min(currentPage - 1, pageCount - 2));
  const pageNumbers = [...new Set([1, windowStart, windowStart + 1, windowStart + 2, pageCount])]
    .filter((number) => number <= pageCount)
    .sort((left, right) => left - right);
  const changePage = (number: number) => {
    setPage(Math.max(1, Math.min(number, pageCount)));
    results.current?.scrollIntoView({ block: "start", behavior: "instant" });
    results.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <div className="public-menu-tools">
        <label className="public-menu-search">
          <Search aria-hidden="true" />
          <input
            type="search"
            aria-label={text.search}
            placeholder={text.search}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <p>{showPrices ? text.priceNote : "Explore " + text.plural + " from this shop."}</p>
      </div>
      {status === "loading" && (
        <p className="public-menu-state" role="status">
          {text.loading}
        </p>
      )}
      {status === "error" && (
        <div className="public-menu-state" role="alert">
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
      {status === "ready" && (
        <>
          <div className="public-menu-categories" role="group" aria-label={text.category}>
            <button
              aria-pressed={!category}
              onClick={() => {
                setCategory("");
                setPage(1);
              }}
            >
              {text.all}
            </button>
            {categories.map((entry) => {
              const name = publicDishName(entry, language, "Other " + text.plural);
              return (
                <button
                  key={entry.id}
                  aria-pressed={category === entry.id}
                  onClick={() => {
                    setCategory(entry.id);
                    setPage(1);
                  }}
                >
                  <span lang={name.lang}>{name.text}</span>
                </button>
              );
            })}
          </div>
          {visible.length > 0 ? (
            <section
              ref={results}
              className="public-menu-results"
              tabIndex={-1}
              aria-label={text.section + " results"}
            >
              <p className="public-menu-count" role="status" aria-atomic="true">
                Showing {start + 1}–{Math.min(start + MENU_PAGE_SIZE, visible.length)} of{" "}
                {visible.length} {visible.length === 1 ? text.singular : text.plural}
              </p>
              <div className="public-menu-grid" id="public-menu-grid">
                {pageItems.map((item) => {
                  const name = publicDishName(item, language, text.fallback);
                  const description = publicDishDescription(item, language);
                  return (
                    <button
                      key={item.id}
                      className="public-menu-card"
                      onClick={() => setSelected(item)}
                      aria-label={`${text.view}: ${name.text}`}
                    >
                      <DishImage food={food} item={item} shop={shop} name={name.text} />
                      <div className="public-menu-card-copy">
                        <h2 lang={name.lang}>{name.text}</h2>
                        <p lang={description.lang}>{description.text}</p>
                        {showPrices && (
                          <div>
                            <strong>{formatCurrency(Number(item.price))}</strong>
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
              {pageCount > 1 && (
                <nav className="public-menu-pagination" aria-label={text.section + " pagination"}>
                  <button
                    type="button"
                    aria-label={"Previous " + text.section.toLowerCase() + " page"}
                    aria-controls="public-menu-grid"
                    disabled={currentPage === 1}
                    onClick={() => changePage(currentPage - 1)}
                  >
                    Previous
                  </button>
                  {pageNumbers.map((number, index) => (
                    <span key={number} className="public-menu-page-number">
                      {index > 0 && number - pageNumbers[index - 1] > 1 && (
                        <span className="public-menu-page-gap" aria-hidden="true">
                          …
                        </span>
                      )}
                      <button
                        type="button"
                        aria-label={`Page ${number}`}
                        aria-current={number === currentPage ? "page" : undefined}
                        aria-controls="public-menu-grid"
                        onClick={() => changePage(number)}
                      >
                        {number}
                      </button>
                    </span>
                  ))}
                  <button
                    type="button"
                    aria-label={"Next " + text.section.toLowerCase() + " page"}
                    aria-controls="public-menu-grid"
                    disabled={currentPage === pageCount}
                    onClick={() => changePage(currentPage + 1)}
                  >
                    Next
                  </button>
                </nav>
              )}
            </section>
          ) : (
            <div className="public-menu-state">
              <p>{items.length ? text.noResults : text.empty}</p>
              {items.length > 0 && (
                <button
                  className="home-button home-button-outline"
                  onClick={() => {
                    setQuery("");
                    setCategory("");
                    setPage(1);
                  }}
                >
                  {text.clear}
                </button>
              )}
            </div>
          )}
        </>
      )}

      <Dialog.Root
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="public-menu-overlay" />
          <Dialog.Content style={presentationStyle(profile)} className="public-menu-dialog">
            {selected && selectedName && selectedDescription && (
              <>
                <DishImage
                  food={food}
                  key={selected.id}
                  item={selected}
                  shop={shop}
                  name={selectedName.text}
                  large
                />
                <div className="public-menu-detail-copy">
                  <Dialog.Title lang={selectedName.lang}>{selectedName.text}</Dialog.Title>
                  <Dialog.Description lang={selectedDescription.lang}>
                    {selectedDescription.text || text.browse}
                  </Dialog.Description>
                  {showPrices && <strong>{formatCurrency(Number(selected.price))}</strong>}
                  {showPrices && <p className="public-menu-price-note">{text.priceNote}</p>}
                </div>
              </>
            )}
            <Dialog.Close className="public-menu-close" aria-label={text.close}>
              <X aria-hidden="true" />
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

export function PublicMenuPage() {
  const [params, setParams] = useSearchParams();
  const { language, changeLanguage } = usePublicMenuLanguage();
  const shop = getPublicShop(params.get("shop"));
  const profile = usePublicShop(shop);
  const text = catalogCopy(profile.storefrontPreset ?? "SHOP");
  usePublicMetadata({
    siteName: profile.name,
    imageUrl: profile.logoUrl,
    title: `${profile.name} | ${shop.label} ${text.section}`,
    description: `Explore the selection from ${profile.name}. Browse by category and find shop contact details.`,
    path: `/menu?shop=${shop.id}`,
  });
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [shop]);
  return (
    <div style={presentationStyle(profile)} className="restaurant-home public-menu-page" lang="en">
      <header className="home-header home-container">
        <Link to="/#top" className="home-brand">
          <BrandImage src={profile.logoUrl} alt="" width="52" height="52" />
          <span>
            {profile.name}
            <small>{text.title}</small>
          </span>
        </Link>
        <Link to="/#top" className="public-menu-home">
          {text.home}
        </Link>
      </header>
      <main className="home-container">
        <section className="public-menu-heading">
          <div>
            <p className="home-eyebrow">
              {text.title} · {shop.label}
            </p>
            <h1>{text.intro}</h1>
            <p>{text.browse}</p>
          </div>
          <div className="public-menu-options">
            <label className="public-menu-shop">
              {text.shop}
              <select
                value={shop.id}
                onChange={(event) => setParams({ shop: event.target.value }, { replace: true })}
              >
                {PUBLIC_SHOPS.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </label>
            <PublicMenuLanguagePicker language={language} onChange={changeLanguage} />
          </div>
        </section>
        <ShopMenu
          profile={profile}
          key={`${shop.id}:${params.get("dish") ?? ""}`}
          shop={shop}
          dishId={params.get("dish")}
          language={language}
        />
      </main>
      <footer className="home-container public-menu-footer">
        <PublicLegalLinks />
      </footer>
    </div>
  );
}
