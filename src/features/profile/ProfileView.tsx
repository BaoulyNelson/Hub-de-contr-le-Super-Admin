import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  Globe,
  KeyRound,
  Mail,
  MapPin,
  Phone,
  Save,
  Trash2,
  UserCircle,
} from 'lucide-react';
import type { AdminProfile, AuthSessionState } from '../../domain/hub.ts';
import { readSafeImageFile } from '../../lib/imageUpload.ts';
import { PasswordManagementPanel } from '../auth/PasswordManagementPanel.tsx';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

type ProfileTab = 'identity' | 'security';

export function ProfileView({
  profile,
  authState,
  mode,
  timezone,
  offline,
  onSaveProfile,
  onChangePassword,
  onUpdatePin,
  onRegenerateRecoveryCodes,
}: {
  profile: AdminProfile;
  authState: AuthSessionState;
  mode: 'demo' | 'live';
  timezone: string;
  offline: boolean;
  onSaveProfile: (next: AdminProfile) => Promise<void>;
  onChangePassword: (input: { currentPassword?: string; newPassword: string }) => Promise<void>;
  onUpdatePin?: (input: { currentPassword?: string; pin: string | null }) => Promise<void>;
  onRegenerateRecoveryCodes: (
    currentPassword?: string,
  ) => Promise<{ codes: string[]; remaining: number }>;
}) {
  const [activeTab, setActiveTab] = useState<ProfileTab>('identity');
  const [form, setForm] = useState<AdminProfile>(structuredClone(profile));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setForm(structuredClone(profile));
  }, [profile]);

  async function handleAvatarChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setSaved(false);
    try {
      const dataUrl = await readSafeImageFile(file);
      setForm((prev) => ({ ...prev, avatarDataUrl: dataUrl }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec du chargement de la photo.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);

    const trimmedUsername = (form.username ?? '').trim();
    if (!trimmedUsername || trimmedUsername.length < 2 || !/^[a-zA-Z0-9._-]+$/.test(trimmedUsername)) {
      setError(
        'Le nom d’utilisateur (connexion) doit contenir au moins 2 caractères (lettres, chiffres, points, tirets ou underscores).',
      );
      return;
    }

    if (form.websiteOrLinkedIn.trim()) {
      try {
        const u = new URL(form.websiteOrLinkedIn.trim());
        if (u.protocol !== 'https:') {
          setError('Le lien LinkedIn ou site personnel doit utiliser HTTPS.');
          return;
        }
      } catch {
        setError('Le lien LinkedIn ou site personnel est invalide.');
        return;
      }
    }

    setSaving(true);
    try {
      await onSaveProfile({
        ...form,
        fullName: form.fullName.trim(),
        username: trimmedUsername,
        jobTitle: form.jobTitle.trim(),
        department: form.department.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        city: form.city.trim(),
        country: form.country.trim(),
        websiteOrLinkedIn: form.websiteOrLinkedIn.trim(),
        bio: form.bio.trim(),
      });
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde du profil.');
    } finally {
      setSaving(false);
    }
  }

  const initials = getInitials(form.fullName);

  return (
    <div className="space-y-6">
      {/* En-tête de profil */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="h-20 bg-gradient-to-r from-slate-900 via-slate-800 to-blue-900 sm:h-24 dark:from-slate-950 dark:via-slate-900 dark:to-blue-950" />
        <div className="px-6 pb-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
              <div className="relative -mt-12 h-24 w-24 shrink-0 overflow-hidden rounded-xl border-4 border-white bg-slate-100 shadow-sm dark:border-slate-900 dark:bg-slate-800">
                {form.avatarDataUrl ? (
                  <img
                    src={form.avatarDataUrl}
                    alt={`Photo de profil de ${form.fullName}`}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center font-mono text-xl font-semibold text-slate-700 dark:text-slate-200">
                    {initials}
                  </div>
                )}
              </div>

              <div className="space-y-1 pt-1 sm:pt-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
                    {form.fullName || 'Super-Administrateur'}
                  </h2>
                  {form.username && (
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      @{form.username}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Compte vérifié
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {[form.jobTitle, form.department].filter(Boolean).join(' · ')}
                </p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                  {form.email && (
                    <span className="inline-flex items-center gap-1">
                      <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                      {form.email}
                    </span>
                  )}
                  {form.phone && (
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                      {form.phone}
                    </span>
                  )}
                  {(form.city || form.country) && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                      {[form.city, form.country].filter(Boolean).join(', ')}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                id="profile-avatar-upload"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleAvatarChange}
                className="sr-only"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Changer la photo</span>
              </button>
              {form.avatarDataUrl && (
                <button
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, avatarDataUrl: null }))}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border border-red-200 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-900/70 dark:bg-slate-900 dark:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Retirer</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Onglets Profil : Identité vs Sécurité & Mot de passe */}
      <div
        role="tablist"
        aria-label="Sections du profil Super-Admin"
        className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'identity'}
          onClick={() => setActiveTab('identity')}
          className={`inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
            activeTab === 'identity'
              ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
              : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <UserCircle className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Identité & Coordonnées</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'security'}
          onClick={() => setActiveTab('security')}
          className={`inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
            activeTab === 'security'
              ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
              : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Sécurité & Mot de passe</span>
        </button>
      </div>

      {activeTab === 'security' ? (
        <PasswordManagementPanel
          authState={authState}
          mode={mode}
          timezone={timezone}
          offline={offline}
          onChangePassword={onChangePassword}
          onUpdatePin={onUpdatePin}
          onRegenerateRecoveryCodes={onRegenerateRecoveryCodes}
        />
      ) : (
        <>
          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Formulaire Identité professionnelle */}
        <form
          onSubmit={handleSubmit}
          className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-2 dark:border-slate-800 dark:bg-slate-900"
        >
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Identité professionnelle & Coordonnées
          </h3>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="prof-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Nom complet *
              </label>
              <input
                id="prof-name"
                type="text"
                required
                value={form.fullName}
                onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="prof-username" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Nom d’utilisateur (connexion) *
              </label>
              <input
                id="prof-username"
                type="text"
                required
                autoComplete="username"
                value={form.username ?? ''}
                onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
                placeholder="Ex. BaoulyNelson"
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Permet la connexion par nom d’utilisateur ou par e-mail.
              </p>
            </div>

            <div>
              <label htmlFor="prof-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Titre / Fonction
              </label>
              <input
                id="prof-title"
                type="text"
                value={form.jobTitle}
                onChange={(e) => setForm((f) => ({ ...f, jobTitle: e.target.value }))}
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="prof-dept" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Département / Service
              </label>
              <input
                id="prof-dept"
                type="text"
                value={form.department}
                onChange={(e) => setForm((f) => ({ ...f, department: e.target.value }))}
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="prof-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Courriel professionnel *
              </label>
              <input
                id="prof-email"
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="prof-phone" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Téléphone / WhatsApp
              </label>
              <input
                id="prof-phone"
                type="text"
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="prof-lang" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Langue de travail
              </label>
              <select
                id="prof-lang"
                value={form.language}
                onChange={(e) => setForm((f) => ({ ...f, language: e.target.value }))}
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="Français">Français</option>
                <option value="Kreyòl Ayisyen">Kreyòl Ayisyen</option>
                <option value="English">English</option>
                <option value="Español">Español</option>
              </select>
            </div>

            <div>
              <label htmlFor="prof-city" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Ville
              </label>
              <input
                id="prof-city"
                type="text"
                value={form.city}
                onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="prof-country" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Pays
              </label>
              <input
                id="prof-country"
                type="text"
                value={form.country}
                onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))}
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="prof-web" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Lien LinkedIn ou Site personnel (HTTPS)
              </label>
              <input
                id="prof-web"
                type="url"
                value={form.websiteOrLinkedIn}
                onChange={(e) => setForm((f) => ({ ...f, websiteOrLinkedIn: e.target.value }))}
                placeholder="https://www.linkedin.com/in/..."
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="prof-bio" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Biographie professionnelle
              </label>
              <textarea
                id="prof-bio"
                rows={4}
                value={form.bio}
                onChange={(e) => setForm((f) => ({ ...f, bio: e.target.value }))}
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            {saved && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <Check className="h-4 w-4" aria-hidden="true" />
                Profil enregistré
              </span>
            )}
            <button
              type="submit"
              disabled={offline || saving}
              className="inline-flex h-10 items-center gap-2 rounded-md bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>{saving ? 'Enregistrement…' : 'Enregistrer le profil'}</span>
            </button>
          </div>
        </form>

        {/* Aperçu carte professionnelle */}
        <aside className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Aperçu carte professionnelle
            </h3>

            <div className="mt-4 flex items-center gap-3">
              <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800">
                {form.avatarDataUrl ? (
                  <img
                    src={form.avatarDataUrl}
                    alt="Aperçu avatar"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center font-mono text-sm font-semibold text-slate-700 dark:text-slate-200">
                    {initials}
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-50">
                  {form.fullName || 'Super-Administrateur'}
                </div>
                <div className="truncate text-xs text-slate-600 dark:text-slate-400">
                  {form.jobTitle || 'Super-administrateur Plateforme'}
                </div>
                <div className="truncate text-xs text-blue-600 dark:text-blue-400">
                  {form.department || 'Direction Plateforme'}
                </div>
              </div>
            </div>

            {form.bio && (
              <p className="mt-4 border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-300">
                {form.bio}
              </p>
            )}

            <dl className="mt-4 space-y-2 border-t border-slate-100 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
              {form.username && (
                <div>
                  Identifiant session : <span className="font-mono">{form.username}</span>
                </div>
              )}
              <div>Langue préférée : {form.language}</div>
              {(form.city || form.country) && (
                <div>Localisation : {[form.city, form.country].filter(Boolean).join(', ')}</div>
              )}
              {form.websiteOrLinkedIn && (
                <div className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400">
                  <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <a
                    href={form.websiteOrLinkedIn}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="truncate hover:underline"
                  >
                    {form.websiteOrLinkedIn}
                  </a>
                </div>
              )}
            </dl>
          </div>
        </aside>
      </div>
        </>
      )}
    </div>
  );
}
