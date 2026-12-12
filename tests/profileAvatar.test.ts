import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getProfileAvatarSource, DEFAULT_PROFILE_AVATAR } from '../src/lib/profileAvatar.ts';

test('uses the static profile image when no uploaded avatar is set', () => {
  assert.equal(getProfileAvatarSource(null), '/assets/aistudio/profil.png');
  assert.equal(getProfileAvatarSource(undefined), DEFAULT_PROFILE_AVATAR);
});

test('prefers an uploaded profile image over the static image', () => {
  const uploadedAvatar = 'data:image/png;base64,abc';
  assert.equal(getProfileAvatarSource(uploadedAvatar), uploadedAvatar);
});
