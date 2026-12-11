import type { MoneyAmount, ProjectEnvironment, ProjectType } from '../domain/telemetry.ts';
import type { AuditAction, ProjectStatus } from '../domain/hub.ts';

const numberFormatter = new Intl.NumberFormat('fr-FR');
const percentFormatter = new Intl.NumberFormat('fr-FR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return 'Non applicable';
  }
  return numberFormatter.format(value);
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return 'Non applicable';
  }
  return `${percentFormatter.format(value)} %`;
}

export function formatLatency(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) {
    return '—';
  }
  return `${numberFormatter.format(Math.round(ms))} ms`;
}

export function formatMinorMoney(amountMinor: number, currency: string): string {
  const code = currency.toUpperCase();
  try {
    const formatter = new Intl.NumberFormat('fr-FR', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return formatter.format(amountMinor / 100);
  } catch {
    return `${numberFormatter.format(amountMinor / 100)} ${code}`;
  }
}

export function formatMoneyList(list: MoneyAmount[] | null | undefined): string {
  if (!list) return 'Non applicable';
  if (list.length === 0) return 'Aucun montant';
  return list.map((m) => formatMinorMoney(m.amount_minor, m.currency)).join(' · ');
}

export const PROJECT_TYPE_LABELS: Record<ProjectType, string> = {
  accounting_saas: 'Comptabilité SaaS',
  education_erp: 'Éducation ERP',
  radio_media: 'Radio / Média',
  generic_saas: 'SaaS générique',
  other: 'Autre',
};

export const ENVIRONMENT_LABELS: Record<ProjectEnvironment, string> = {
  production: 'Production',
  staging: 'Préproduction',
  development: 'Développement',
};

export const STATUS_LABELS: Record<ProjectStatus, string> = {
  online: 'En ligne',
  degraded: 'Dégradé',
  offline: 'Hors ligne',
  auth_error: 'Erreur d’auth',
  schema_error: 'Schéma invalide',
  disabled: 'Désactivé',
  never_synced: 'Jamais synchronisé',
};

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  'auth.login': 'Connexion super-admin',
  'auth.login_failed': 'Échec de connexion',
  'auth.logout': 'Déconnexion',
  'auth.setup': 'Configuration initiale admin',
  'auth.locked': 'Verrouillage de session',
  'auth.unlocked': 'Déverrouillage de session',
  'auth.unlock_failed': 'Échec de déverrouillage',
  'auth.password_changed': 'Modification du mot de passe',
  'auth.password_reset': 'Réinitialisation par code de secours',
  'auth.pin_updated': 'Code PIN modifié',
  'auth.recovery_codes_regenerated': 'Génération des codes de secours',
  'project.created': 'Ajout de projet',
  'project.updated': 'Modification de projet',
  'project.deleted': 'Suppression de projet',
  'project.toggled': 'Activation / désactivation',
  'project.token_rotated': 'Rotation de jeton',
  'project.tested': 'Test de connexion',
  'project.synced': 'Synchronisation manuelle',
  'sync.all': 'Synchronisation globale',
  'settings.updated': 'Mise à jour des paramètres',
  'profile.updated': 'Mise à jour du profil Super-Admin',
};
