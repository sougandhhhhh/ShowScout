export default function StatCard({ label, value, icon: Icon, hint, accent = 'brand' }) {
  const accents = {
    brand: 'text-brand bg-brand/10 border-brand/25',
    bms: 'text-bms bg-bms/10 border-bms/25',
    district: 'text-district bg-district/10 border-district/25',
    positive: 'text-positive bg-positive/10 border-positive/25',
    muted: 'text-muted bg-panel-2 border-line',
  };

  return (
    <div className="stat-card">
      <div className="flex items-start justify-between gap-2">
        <p className="stat-label">{label}</p>
        {Icon && (
          <span className={`flex size-7 items-center justify-center rounded-lg border ${accents[accent] || accents.brand}`}>
            <Icon className="size-3.5" aria-hidden="true" />
          </span>
        )}
      </div>
      <p className="stat-value">{value}</p>
      {hint && <p className="mt-4 text-[11px] leading-snug text-muted">{hint}</p>}
    </div>
  );
}
