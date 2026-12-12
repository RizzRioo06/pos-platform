import { ArrowLeft, Globe, ShoppingCart } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useLanguage } from "../../../contexts/LanguageContext";
import { getCustomerText } from "../customerI18n";
import { useCustomerCart } from "../CustomerCartContext";

interface CustomerHeaderProps {
  title: string;
  subtitle?: string;
  backTo?: string;
  showCart?: boolean;
}

export function CustomerHeader({
  title,
  subtitle,
  backTo,
  showCart = true,
}: CustomerHeaderProps) {
  const navigate = useNavigate();
  const { cartCount } = useCustomerCart();
  const { language, setLanguage } = useLanguage();

  const handleLanguageToggle = () => {
    const order = ["EN", "TH", "MM"] as const;
    const index = order.indexOf(language);
    setLanguage(order[(index + 1) % order.length]);
  };

  return (
    <div className="sticky top-0 z-30 border-b border-border bg-card shadow-sm">
      <div className="px-4 py-4">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => (backTo ? navigate(backTo) : navigate(-1))}
            className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-secondary"
            aria-label={getCustomerText(language, "goBack")}
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1 text-center">
            <h1 className="truncate text-lg font-semibold text-foreground">
              {title}
            </h1>
            {subtitle && (
              <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleLanguageToggle}
              className="flex items-center gap-1 rounded-lg px-2 py-2 text-xs text-muted-foreground hover:bg-secondary"
              aria-label={getCustomerText(language, "changeLanguage")}
            >
              <Globe className="h-4 w-4" />
              {language}
            </button>
            {showCart ? (
              <button
                type="button"
                onClick={() => navigate("/customer/cart")}
                className="relative flex h-10 w-10 items-center justify-center rounded-lg hover:bg-secondary"
                aria-label={getCustomerText(language, "openCart")}
              >
                <ShoppingCart className="h-5 w-5" />
                {cartCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-xs text-destructive-foreground">
                    {cartCount}
                  </span>
                )}
              </button>
            ) : (
              <span className="h-10 w-10" />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
