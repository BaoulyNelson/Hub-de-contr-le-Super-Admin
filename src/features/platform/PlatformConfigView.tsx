import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Building2, Check, Globe, Mail, MapPin, Phone, Save, ShieldCheck, Trash2, Upload } from 'lucide-react';
import type { HubSettings, PlatformConfig } from '../../domain/hub.ts';
import { readSafeImageFile } from '../../lib/imageUpload.ts';

const FALLBACK_PLATFORM: PlatformConfig = {
  platformName: 'Hub de contrôle Super-Admin',
  tagline: 'Console de supervision SaaS multi-projets',
  organizationName: 'Direction Plateforme',
  logoDataUrl: null,
  supportEmail: '',
  supportPhone: '',
  address: '',
  city: 'Port-au-Prince',
  country: 'Haïti',
  websiteUrl: '',
};

export function PlatformConfigView({
  settings,
  offline,
  onSaveSettings,
  embedded = false,
}: {
  settings: HubSettings;
  offline: boolean;
  onSaveSettings: (next: HubSettings) => Promise<void>;
  embedded?: boolean;
}) {
  const [platform, setPlatform] = useState<PlatformConfig>({
    ...FALLBACK_PLATFORM,
    ...(settings.platform ?? {}),
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setPlatform({
      ...FALLBACK_PLATFORM,
      ...(settings.platform ?? {}),
    });
  }, [settings.platform]);

  async function handleLogoChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setSaved(false);
    try {
      const dataUrl = await readSafeImageFile(file);
      setPlatform((prev) => ({ ...prev, logoDataUrl: dataUrl }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec du chargement du logo.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);

    if (platform.websiteUrl.trim()) {
      try {
        const u = new URL(platform.websiteUrl.trim());
        if (u.protocol !== 'https:') {
          setError('L’URL du site web doit utiliser le protocole HTTPS.');
          return;
        }
      } catch {
        setError('L’URL du site web est invalide.');
        return;
      }
    }

    setSaving(true);
    try {
      await onSaveSettings({
        ...settings,
        platform: {
          ...platform,
          platformName: platform.platformName.trim(),
          tagline: platform.tagline.trim(),
          organizationName: platform.organizationName.trim(),
          supportEmail: platform.supportEmail.trim(),
          supportPhone: platform.supportPhone.trim(),
          address: platform.address.trim(),
          city: platform.city.trim(),
          country: platform.country.trim(),
          websiteUrl: platform.websiteUrl.trim(),
        },
      });
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {!embedded && (
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50">
            Identité & Configuration de la plateforme
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Personnalisez le logo, le nom affiché dans la console et les coordonnées officielles de votre plateforme de supervision.
          </p>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-300"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <form onSubmit={handleSubmit} className="space-y-6 lg:col-span-2">
          {/* Logo avec aperçu */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Logo de la plateforme
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Formats acceptés : PNG, JPEG ou WebP (500 Ko max). Affiché dans la barre latérale et l’en-tête.
            </p>

            <div className="mt-4 flex flex-col items-start gap-4 sm:flex-row sm:items-center">
              <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-950">
                {platform.logoDataUrl ? (
                  <img
                    src={platform.logoDataUrl}
                    alt="Aperçu du logo de la plateforme"
                    className="h-full w-full object-contain p-1.5"
                  />
                ) : (
                  <ShieldCheck className="h-8 w-8 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  id="platform-logo-upload"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleLogoChange}
                  className="sr-only"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-10 items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>Importer un logo</span>
                </button>
                {platform.logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setPlatform((p) => ({ ...p, logoDataUrl: null }))}
                    className="inline-flex h-10 items-center gap-1.5 rounded-md border border-red-200 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-900/70 dark:bg-slate-900 dark:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Retirer</span>
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Identité & Coordonnées */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Nom et coordonnées de l’organisation
            </h3>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="plat-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nom de la plateforme *
                </label>
                <input
                  id="plat-name"
                  type="text"
                  required
                  value={platform.platformName}
                  onChange={(e) => setPlatform((p) => ({ ...p, platformName: e.target.value }))}
                  className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label htmlFor="plat-org" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Raison sociale / Entité
                </label>
                <input
                  id="plat-org"
                  type="text"
                  value={platform.organizationName}
                  onChange={(e) => setPlatform((p) => ({ ...p, organizationName: e.target.value }))}
                  className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="plat-tagline" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Sous-titre / Description courte
                </label>
                <input
                  id="plat-tagline"
                  type="text"
                  value={platform.tagline}
                  onChange={(e) => setPlatform((p) => ({ ...p, tagline: e.target.value }))}
                  className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label htmlFor="plat-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  E-mail de support
                </label>
                <input
                  id="plat-email"
                  type="email"
                  value={platform.supportEmail}
                  onChange={(e) => setPlatform((p) => ({ ...p, supportEmail: e.target.value }))}
                  className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label htmlFor="plat-phone" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Téléphone / WhatsApp
                </label>
                <input
                  id="plat-phone"
                  type="text"
                  value={platform.supportPhone}
                  onChange={(e) => setPlatform((p) => ({ ...p, supportPhone: e.target.value }))}
                  className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="plat-address" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Adresse
                </label>
                <input
                  id="plat-address"
                  type="text"
                  value={platform.address}
                  onChange={(e) => setPlatform((p) => ({ ...p, address: e.target.value }))}
                  className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label htmlFor="plat-city" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Ville
                </label>
                <input
                  id="plat-city"
                  type="text"
                  value={platform.city}
                  onChange={(e) => setPlatform((p) => ({ ...p, city: e.target.value }))}
                  className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label htmlFor="plat-country" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Pays
                </label>
                <input
                  id="plat-country"
                  type="text"
                  value={platform.country}
                  onChange={(e) => setPlatform((p) => ({ ...p, country: e.target.value }))}
                  className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="plat-website" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Site web officiel (HTTPS)
                </label>
                <input
                  id="plat-website"
                  type="url"
                  value={platform.websiteUrl}
                  onChange={(e) => setPlatform((p) => ({ ...p, websiteUrl: e.target.value }))}
                  placeholder="https://votre-plateforme.ht"
                  className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
          </section>

          <div className="flex items-center justify-end gap-3">
            {saved && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <Check className="h-4 w-4" aria-hidden="true" />
                Configuration enregistrée
              </span>
            )}
            <button
              type="submit"
              disabled={offline || saving}
              className="inline-flex h-10 items-center gap-2 rounded-md bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>{saving ? 'Enregistrement…' : 'Enregistrer la plateforme'}</span>
            </button>
          </div>
        </form>

        {/* Aperçu en direct */}
        <aside className="space-y-4">
          <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Aperçu en direct
            </div>

            <div className="mt-4 flex items-center gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-950">
                {platform.logoDataUrl ? (
                  <img
                    src={platform.logoDataUrl}
                    alt="Aperçu logo"
                    className="h-full w-full object-contain p-1"
                  />
                ) : (
                  <ShieldCheck className="h-6 w-6 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-50">
                  {platform.platformName || 'Hub de contrôle'}
                </div>
                <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {platform.tagline || 'Console de supervision'}
                </div>
              </div>
            </div>

            <dl className="mt-4 space-y-2.5 text-xs">
              {platform.organizationName && (
                <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                  <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                  <span>{platform.organizationName}</span>
                </div>
              )}
              {platform.supportEmail && (
                <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                  <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                  <span className="truncate">{platform.supportEmail}</span>
                </div>
              )}
              {platform.supportPhone && (
                <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                  <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                  <span className="font-mono">{platform.supportPhone}</span>
                </div>
              )}
              {(platform.city || platform.country) && (
                <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                  <span>
                    {[platform.address, platform.city, platform.country].filter(Boolean).join(', ')}
                  </span>
                </div>
              )}
              {platform.websiteUrl && (
                <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400">
                  <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate font-mono">{platform.websiteUrl}</span>
                </div>
              )}
            </dl>
          </div>
        </aside>
      </div>
    </div>
  );
}
