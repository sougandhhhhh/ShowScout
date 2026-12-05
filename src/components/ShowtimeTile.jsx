import React from 'react';
import { Check } from 'lucide-react';
import { rupees } from '@showscout/shared';

/**
 * Ticket-stub showtime tile used consistently across Discover, Showtimes, Movie detail,
 * and City showtime listings. Pairs every status and selected state with explicit icons/text.
 */
export function ShowtimeTile({
  time,
  format,
  language,
  priceFromPaise,
  price,
  status,
  availability,
  selected = false,
  justSelected = false,
  onClick,
  href,
  onNavigate,
  disabled = false,
}) {
  const isSoldOut = status === 'sold_out' || status === 'cancelled' || availability === 'Sold out';
  const isFilling = status === 'fast_filling' || availability === 'Filling fast';
  const priceLabel =
    priceFromPaise != null && priceFromPaise > 0
      ? rupees(priceFromPaise)
      : price != null && price > 0
        ? `₹${price}`
        : null;
  const subLabel = [format, language].filter(Boolean).join(' · ') || 'Standard';
  const statusText = isSoldOut ? 'Sold out' : isFilling ? 'Filling fast' : 'Available';

  const classes = [
    'ticket-stub-tile',
    selected ? 'is-selected' : '',
    justSelected ? 'is-popping' : '',
    isFilling ? 'is-filling' : '',
    isSoldOut ? 'is-sold-out' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const inner = (
    <>
      <span className="stub-top">
        <strong className="stub-time tabular-nums">{time}</strong>
        {selected && (
          <span className="stub-check" aria-hidden="true">
            <Check size={12} />
          </span>
        )}
      </span>
      <span className="stub-format">{subLabel}</span>
      <span className="stub-divider" aria-hidden="true" />
      <span className="stub-bottom">
        <span className="stub-price tabular-nums">{priceLabel ?? 'Info'}</span>
        <span className="stub-status">{statusText}</span>
      </span>
    </>
  );

  if (href && onNavigate) {
    return (
      <a
        className={classes}
        href={href}
        onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          onNavigate(href);
        }}
        aria-label={`${time}, ${subLabel}${priceLabel ? `, ${priceLabel}` : ''}, ${statusText}`}
      >
        {inner}
      </a>
    );
  }

  return (
    <button
      type="button"
      className={classes}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      aria-label={`${time}, ${subLabel}${priceLabel ? `, ${priceLabel}` : ''}, ${statusText}`}
    >
      {inner}
    </button>
  );
}
