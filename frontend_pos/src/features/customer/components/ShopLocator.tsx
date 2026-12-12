import { MapPin, Phone } from "lucide-react";
import { useState } from "react";
import { getPublicShop, PUBLIC_SHOPS } from "../publicMenu";
import { SHOWCASE_COPY } from "../showcaseCopy";

export function ShopLocator() {
  const text = SHOWCASE_COPY;
  const [selectedId, setSelectedId] = useState(() => getPublicShop(null).id);
  const selected = getPublicShop(selectedId);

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
          {PUBLIC_SHOPS.map((shop) => (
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
                  <small>Ahnyar House</small>
                  <strong>{shop.label}</strong>
                  <span>{text.shopDetail}</span>
                </span>
                <span className="home-location-radio" aria-hidden="true" />
              </button>
              <div className="home-location-meta">
                <a
                  href={`tel:${shop.phone}`}
                  aria-label={`${text.call}: ${shop.label}, ${shop.phone}`}
                >
                  <Phone aria-hidden="true" />
                  {shop.phone}
                </a>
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
            <span>Ahnyar House · {selected.label}</span>
            <a href={selected.mapUrl} target="_blank" rel="noopener noreferrer">
              Google Maps
            </a>
          </div>
          <iframe
            key={selected.id}
            className="home-shop-map"
            src={selected.mapEmbedUrl}
            title={`Ahnyar House ${selected.label} — Google Maps`}
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        </div>
      </div>
    </div>
  );
}
