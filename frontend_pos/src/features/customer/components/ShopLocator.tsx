import { MapPin, Phone } from "lucide-react";
import { useState } from "react";
import { getPublicShop, type PublicShop } from "../publicMenu";
import { SHOWCASE_COPY } from "../showcaseCopy";

export function ShopLocator({ shops }: { shops: PublicShop[] }) {
  const text = SHOWCASE_COPY;
  const [selectedId, setSelectedId] = useState(() => getPublicShop(null).id);
  const selected = shops.find((shop) => shop.id === selectedId) ?? shops[0]!;

  return (
    <div className="home-locator">
      <div className="home-locator-layout">
        <div className="home-locator-list" role="group" aria-label={text.selectLocation}>
          <div className="home-locator-heading">
            <span>
              <MapPin aria-hidden="true" />
              {text.shops}
            </span>
            <p>{text.selectLocation}</p>
          </div>
          {shops.map((shop) => (
            <article
              className={`home-locator-entry${shop.id === selectedId ? " is-selected" : ""}`}
              key={shop.id}
            >
              <button
                type="button"
                className="home-location-select"
                aria-pressed={shop.id === selectedId}
                aria-controls="home-location-map"
                onClick={() => setSelectedId(shop.id)}
              >
                <span className="home-location-pin">
                  <MapPin aria-hidden="true" />
                </span>
                <span className="home-location-name">
                  <small>{shop.name}</small>
                  <strong>{shop.label}</strong>
                  <span>{text.shopDetail}</span>
                </span>
                <span className="home-location-radio" aria-hidden="true" />
              </button>
              <div className="home-location-meta">
                {shop.phone && (
                  <a
                    href={`tel:${shop.phone}`}
                    aria-label={`${text.call}: ${shop.label}, ${shop.phone}`}
                  >
                    <Phone aria-hidden="true" />
                    {shop.phone}
                  </a>
                )}
                {shop.id === selectedId && (
                  <span className="home-location-selected">{text.viewingMap}</span>
                )}
              </div>
            </article>
          ))}
          <p className="home-locator-note">{text.locationNote}</p>
        </div>
        <div className="home-locator-map-panel" id="home-location-map">
          <div className="home-locator-map-caption">
            <span>
              {selected.name} · {selected.label}
            </span>
            {selected.mapUrl && (
              <a href={selected.mapUrl} target="_blank" rel="noopener noreferrer">
                Get directions
              </a>
            )}
          </div>
          {selected.mapEmbedUrl ? (
            <iframe
              key={selected.id}
              className="home-shop-map"
              src={selected.mapEmbedUrl}
              title={`${selected.name} ${selected.label} — Google Maps`}
              loading="lazy"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
            />
          ) : (
            <p className="p-6">
              {selected.address || "Location details have not been configured yet."}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
