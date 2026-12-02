import { ResponsiveContainer } from 'recharts';

export default function ChartCard({ title, subtitle, height = 260, children, actions, footer }) {
  return (
    <section className="card overflow-hidden">
      <div className="card-header">
        <div>
          <h2 className="card-title">{title}</h2>
          {subtitle && <p className="card-subtitle mt-0.5">{subtitle}</p>}
        </div>
        {actions}
      </div>
      <div className="p-4" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
      {footer && <div className="border-t border-line-soft px-4 py-2.5 text-[11px] text-muted">{footer}</div>}
    </section>
  );
}
