interface StatusBadgeProps {
  status: string;
  variant?: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
}

const badgeStyles: Record<NonNullable<StatusBadgeProps['variant']>, string> = {
  success: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  warning: 'bg-amber-50 text-amber-800 border-amber-200',
  danger: 'bg-rose-50 text-rose-800 border-rose-200',
  info: 'bg-clinical-50 text-clinical-800 border-clinical-200',
  neutral: 'bg-slate-100 text-slate-700 border-slate-200',
};

function inferVariant(status: string): NonNullable<StatusBadgeProps['variant']> {
  const s = status.toLowerCase();
  if (['active', 'resolved', 'success', 'confirmed_candidate', 'verified'].includes(s)) {
    return 'success';
  }
  if (['open', 'low_confidence', 'pending'].includes(s)) {
    return 'info';
  }
  if (['unresolved', 'not_confirmed', 'warning'].includes(s)) {
    return 'warning';
  }
  if (['deactivated', 'revoked', 'failure', 'rejected', 'capture_failed'].includes(s)) {
    return 'danger';
  }
  return 'neutral';
}

export function StatusBadge({ status, variant }: StatusBadgeProps) {
  const resolvedVariant = variant ?? inferVariant(status);
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${badgeStyles[resolvedVariant]}`}
    >
      {status.replace(/_/g, ' ')}
    </span>
  );
}
