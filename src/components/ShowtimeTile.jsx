import React from 'react';
import { ArrowUpRight, Check } from 'lucide-react';
import { rupees } from '@showscout/shared';

/**
 * Ticket-stub showtime tile used consistently across Discover, Showtimes, Movie detail,
 * and District/City showtime listings. Pairs price ("From ₹..."), format, stale label,
 * and an outbound platform link without claiming ShowScout sells tickets.
 */
export function ShowtimeTile({
  time,
  format,
  language,
  priceFromPaise,
  price,
  currency = 'INR',
  status,
  listingStatus,
  availability,
  bookingUrl,
  bookingLabel = 'Book on District',
  selected = false,
  justSelected = false,
  onClick,
  href,
  onNavigate,
  disabled = false,
  isPast = false,
}) {
  const isStale = listingStatus === 'stale' || status === 'stale';
  const isCancelled = status === 'cancelled' || availability === 'Cancelled';
  const isSoldOut = status === 'sold_out' || availability === 'Sold out';
  const isFilling = status === 'fast_filling' || availability === 'Filling fast';
  const formattedPrice =
    priceFromPaise != null && priceFromPaise > 0
      ? `From ${rupees(priceFromPaise)}`
      : price != null && price > 0
        ? `From ${currency === 'INR' || !currency ? '₹' : `${currency} `}${price}`
        : null;
  const subLabel = [format, language].filter(Boolean).join(' · ') || 'Standard';
  const statusText = isPast ? 'Showtime passed' : isStale
    ? 'Not seen in the latest update'
    : isCancelled
      ? 'Cancelled'
      : isSoldOut
      ? 'Sold out'
      : isFilling
        ? 'Filling fast'
        : 'Availability not provided';

  const classes = [
    'ticket-stub-tile',
    selected ? 'is-selected' : '',
    justSelected ? 'is-popping' : '',
    isFilling ? 'is-filling' : '',
    isSoldOut || isCancelled ? 'is-sold-out' : '',
    isStale ? 'is-stale' : '',
    isPast ? 'is-past' : '',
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
        <span className="stub-price tabular-nums">{formattedPrice ?? 'Price N/A'}</span>
        <span className={`stub-status ${isStale ? 'is-stale-text' : ''}`}>{statusText}</span>
      </span>
    </>
  );

  const mainTrigger = href && onNavigate ? (
    <a
      className={classes}
      href={href}
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onNavigate(href);
      }}
      aria-label={`${time}, ${subLabel}${formattedPrice ? `, ${formattedPrice}` : ''}, ${statusText}`}
    >
      {inner}
    </a>
  ) : (
    <button
      type="button"
      className={classes}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      aria-label={`${time}, ${subLabel}${formattedPrice ? `, ${formattedPrice}` : ''}, ${statusText}`}
    >
      {inner}
    </button>
  );

  if (!bookingUrl || isPast || isCancelled) return mainTrigger;

  return (
    <div className="ticket-stub-wrap">
      {mainTrigger}
      <a
        className="stub-book-link"
        href={bookingUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${bookingLabel} for ${time} (${subLabel})`}
      >
        <span>{bookingLabel}</span>
        <ArrowUpRight size={12} />
      </a>
    </div>
  );
}
