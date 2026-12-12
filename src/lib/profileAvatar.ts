export const DEFAULT_PROFILE_AVATAR = '/assets/aistudio/profil.png';

export function getProfileAvatarSource(avatarDataUrl: string | null | undefined): string {
  return avatarDataUrl || DEFAULT_PROFILE_AVATAR;
}
