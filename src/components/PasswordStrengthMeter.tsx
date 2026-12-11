import { Check, X } from 'lucide-react';
import { evaluatePasswordStrength } from '../lib/passwordPolicy.ts';

export function PasswordStrengthMeter({
  password,
  email,
}: {
  password: string;
  email?: string | null;
}) {
  const result = evaluatePasswordStrength(password, email);

  const barColors: Record<0 | 1 | 2 | 3 | 4, string> = {
    0: 'bg-slate-200 dark:bg-slate-800',
    1: 'bg-red-500',
    2: 'bg-amber-500',
    3: 'bg-blue-600',
    4: 'bg-emerald-600',
  };

  const labelColors: Record<0 | 1 | 2 | 3 | 4, string> = {
    0: 'text-slate-500 dark:text-slate-400',
    1: 'text-red-600 dark:text-red-400',
    2: 'text-amber-600 dark:text-amber-400',
    3: 'text-blue-600 dark:text-blue-400',
    4: 'text-emerald-600 dark:text-emerald-400',
  };

  return (
    <div className="mt-2 space-y-2 rounded-md border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-medium text-slate-600 dark:text-slate-400">
          Robustesse du mot de passe
        </span>
        <span className={`font-semibold ${labelColors[result.score]}`}>
          {password ? result.label : 'Non saisi'}
        </span>
      </div>

      <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
        {[1, 2, 3, 4].map((step) => (
          <div
            key={step}
            className={`h-1.5 rounded-full transition-colors ${
              result.score >= step ? barColors[result.score] : 'bg-slate-200 dark:bg-slate-800'
            }`}
          />
        ))}
      </div>

      <ul className="grid grid-cols-1 gap-1 pt-0.5 sm:grid-cols-2">
        {result.checks.map((check) => (
          <li
            key={check.id}
            className={`flex items-center gap-1.5 text-[11px] ${
              check.passed
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {check.passed ? (
              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <X className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
            )}
            <span>{check.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
