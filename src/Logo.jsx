import React from 'react';

export function Logo({ compact = false }) {
  return <span className={compact ? 'logo-lockup logo-compact' : 'logo-lockup'}><img className="logo-mark" src="/showscout-logo.svg" alt="" aria-hidden="true" width="512" height="512"/><span>Show<span>Scout</span></span></span>;
}
