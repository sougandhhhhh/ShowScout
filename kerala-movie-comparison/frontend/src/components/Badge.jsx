const TONES = {
  bms: 'badge-bms',
  district: 'badge-district',
  success: 'badge-success',
  warning: 'badge-warning',
  danger: 'badge-danger',
  neutral: 'badge-neutral',
};

export function Badge({ tone = 'neutral', children, className = '', ...rest }) {
  return (
    <span className={`badge ${TONES[tone] || TONES.neutral} ${className}`} {...rest}>
      {children}
    </span>
  );
}

export function PlatformBadges({ onBms, onDistrict, platforms }) {
  const list = platforms || [onBms ? 'bms' : null, onDistrict ? 'district' : null].filter(Boolean);
  if (!list.length) return <span className="text-muted-2">—</span>;
  return (
    <span className="flex flex-wrap items-center gap-1">
      {list.includes('bms') && <Badge tone="bms">BMS</Badge>}
      {list.includes('district') && <Badge tone="district">District</Badge>}
    </span>
  );
}

const STATUS_TONES = {
  matched: 'success',
  both: 'success',
  bms_only: 'bms',
  district_only: 'district',
  pending_review: 'warning',
  review: 'warning',
  success: 'success',
  partial: 'warning',
  failed: 'danger',
  duplicate: 'neutral',
  running: 'warning',
};

const STATUS_LABELS = {
  matched: 'Matched',
  both: 'Both',
  bms_only: 'BMS only',
  district_only: 'District only',
  pending_review: 'Needs review',
  success: 'Success',
  partial: 'Partial',
  failed: 'Failed',
  duplicate: 'Duplicate',
  running: 'Running',
  equal: 'Equal',
};

export function StatusBadge({ status, label }) {
  if (!status) return <span className="text-muted-2">—</span>;
  return (
    <Badge tone={STATUS_TONES[status] || 'neutral'}>
      {label || STATUS_LABELS[status] || String(status).replace(/_/g, ' ')}
    </Badge>
  );
}

export default Badge;
