import { useCallback, useEffect, useRef, useState } from "react";
import type { MouseEvent, PointerEvent } from "react";

export const CAROUSEL_SPEED_PX_PER_SECOND = 28;

export function useShowcaseCarousel(itemCount: number) {
  const track = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ previous: false, next: false });
  const [playing, setPlaying] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(true);
  const [inView, setInView] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);
  const drag = useRef<{ pointerId: number; x: number; left: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  const updatePosition = useCallback(() => {
    const element = track.current;
    if (element)
      setPosition((previous) => {
        const next = {
          previous: element.scrollLeft > 4,
          next: element.scrollLeft + element.clientWidth < element.scrollWidth - 4,
        };
        return previous.previous === next.previous && previous.next === next.next ? previous : next;
      });
  }, []);

  useEffect(() => {
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const updateMotion = () => setReducedMotion(media?.matches ?? false);
    const updateVisibility = () => setVisible(!document.hidden);
    updateMotion();
    updateVisibility();
    media?.addEventListener?.("change", updateMotion);
    document.addEventListener("visibilitychange", updateVisibility);
    return () => {
      media?.removeEventListener?.("change", updateMotion);
      document.removeEventListener("visibilitychange", updateVisibility);
    };
  }, []);

  useEffect(() => {
    const element = track.current;
    updatePosition();
    window.addEventListener("resize", updatePosition);
    const resize = window.ResizeObserver ? new window.ResizeObserver(updatePosition) : null;
    const intersection = window.IntersectionObserver
      ? new window.IntersectionObserver(([entry]) => setInView(entry.isIntersecting), {
          threshold: 0.15,
        })
      : null;
    if (element) {
      resize?.observe(element);
      intersection?.observe(element);
    }
    return () => {
      window.removeEventListener("resize", updatePosition);
      resize?.disconnect();
      intersection?.disconnect();
    };
  }, [itemCount, updatePosition]);

  useEffect(() => {
    if (!playing || hovered || focused || !visible || !inView || reducedMotion || itemCount < 2)
      return;
    let frame: number;
    let lastTime: number | undefined;
    let direction = 1;
    const schedule =
      window.requestAnimationFrame?.bind(window) ??
      ((callback: FrameRequestCallback) => window.setTimeout(() => callback(Date.now()), 16));
    const cancel = window.cancelAnimationFrame?.bind(window) ?? window.clearTimeout.bind(window);
    const animate = (time: number) => {
      const element = track.current;
      if (element && lastTime !== undefined) {
        const maximum = element.scrollWidth - element.clientWidth;
        if (maximum > 4) {
          if (element.scrollLeft >= maximum - 1) direction = -1;
          else if (element.scrollLeft <= 0) direction = 1;
          const distance = (Math.min(time - lastTime, 64) * CAROUSEL_SPEED_PX_PER_SECOND) / 1000;
          element.scrollLeft = Math.max(
            0,
            Math.min(maximum, element.scrollLeft + direction * distance),
          );
        }
      }
      lastTime = time;
      frame = schedule(animate);
    };
    const element = track.current;
    element?.setAttribute("data-auto-moving", "true");
    frame = schedule(animate);
    return () => {
      cancel(frame);
      element?.removeAttribute("data-auto-moving");
    };
  }, [playing, hovered, focused, visible, inView, reducedMotion, itemCount]);

  const move = (direction: number) => {
    const element = track.current;
    if (element)
      element.scrollBy({
        left: direction * element.clientWidth * 0.85,
        behavior: reducedMotion ? "auto" : "smooth",
      });
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    suppressClick.current = false;
    if (event.pointerType === "touch") {
      setPlaying(false);
      return;
    }
    if (event.button !== 0) return;
    drag.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      left: event.currentTarget.scrollLeft,
      moved: false,
    };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const distance = event.clientX - current.x;
    if (!current.moved && Math.abs(distance) < 6) return;
    if (!current.moved) {
      current.moved = true;
      setPlaying(false);
      event.currentTarget.setPointerCapture?.(event.pointerId);
      event.currentTarget.style.scrollSnapType = "none";
      event.currentTarget.dataset.dragging = "true";
    }
    event.currentTarget.scrollLeft = current.left - distance;
  };
  const finishDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current || drag.current.pointerId !== event.pointerId) return;
    suppressClick.current = drag.current.moved;
    drag.current = null;
    event.currentTarget.style.scrollSnapType = "";
    delete event.currentTarget.dataset.dragging;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const onClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    if (suppressClick.current) {
      event.preventDefault();
      event.stopPropagation();
      suppressClick.current = false;
    }
  };

  return {
    track,
    position,
    playing,
    reducedMotion,
    setPlaying,
    setHovered,
    setFocused,
    updatePosition,
    move,
    onPointerDown,
    onPointerMove,
    onPointerUp: finishDrag,
    onPointerCancel: finishDrag,
    onClickCapture,
  };
}
