import { AlertTriangle } from 'lucide-react';

export function DisclaimerBanner() {
  return (
    <div
      role="region"
      aria-label="Academic prototype notice"
      className="bg-amber-50 border-b border-amber-200 text-amber-950 px-4 py-2 text-xs sm:text-sm font-medium"
    >
      <div className="max-w-7xl mx-auto flex items-center justify-center gap-2 text-center">
        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
        <span>
          <strong>Academic prototype. Not clinically validated. Use synthetic data only.</strong>{' '}
          <span className="hidden md:inline text-amber-900">
            This system does not diagnose, prescribe, or direct treatment.
          </span>
        </span>
      </div>
    </div>
  );
}
