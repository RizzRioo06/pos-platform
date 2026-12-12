import { Phone } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

interface ContactIconProps {
  kind: "phone" | "facebook" | "googlemaps" | "line";
  label: string;
  detail: string;
  href?: string;
  tapHint: string;
}

export function ContactIcon({ kind, label, detail, href, tapHint }: ContactIconProps) {
  const [open, setOpen] = useState(false);
  const [touch, setTouch] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const touchPointer = useRef(false);
  const touchArmed = useRef(false);
  const tooltipId = useId();

  useEffect(() => {
    if (!open) return;
    const dismiss = () => {
      setOpen(false);
      touchArmed.current = false;
    };
    const outside = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) dismiss();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const icon =
    kind === "phone" ? (
      <Phone aria-hidden="true" />
    ) : (
      <img
        src={`/showcase/icons/${kind}.svg`}
        alt=""
        aria-hidden="true"
        width="24"
        height="24"
        loading="lazy"
      />
    );
  const className = `home-contact-icon home-contact-${kind}`;

  return (
    <div
      className="home-contact-item"
      ref={container}
      onMouseEnter={() => {
        if (!touchPointer.current) setOpen(true);
      }}
      onMouseLeave={() => {
        if (!touchPointer.current) setOpen(false);
      }}
    >
      {href ? (
        <a
          className={className}
          href={href}
          target={kind === "phone" ? undefined : "_blank"}
          rel={kind === "phone" ? undefined : "noopener noreferrer"}
          aria-label={`${label}: ${detail}`}
          aria-describedby={open ? tooltipId : undefined}
          onPointerDown={(event) => {
            touchPointer.current = event.pointerType === "touch";
            setTouch(touchPointer.current);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            setOpen(false);
            touchArmed.current = false;
          }}
          onClick={(event) => {
            // Touch has no hover: first tap reveals the details, next tap follows the link.
            if (touchPointer.current && event.detail !== 0 && !touchArmed.current) {
              event.preventDefault();
              touchArmed.current = true;
              setOpen(true);
            }
          }}
        >
          {icon}
        </a>
      ) : (
        <button
          className={className}
          type="button"
          aria-disabled="true"
          aria-label={`${label}: ${detail}`}
          aria-describedby={open ? tooltipId : undefined}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onClick={() => setOpen(true)}
        >
          {icon}
        </button>
      )}
      {open && (
        <span className="home-contact-tooltip" role="tooltip" id={tooltipId}>
          <strong>{label}</strong>
          <span>{detail}</span>
          {touch && href && <small>{tapHint}</small>}
        </span>
      )}
    </div>
  );
}
