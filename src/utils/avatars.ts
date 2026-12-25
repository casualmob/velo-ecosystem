import avatarFemale1 from '../assets/icons/avatar-female-1.webp?inline';
import avatarFemale2 from '../assets/icons/avatar-female-2.webp?inline';
import avatarMale1 from '../assets/icons/avatar-male-1.webp?inline';
import avatarDeveloper from '../assets/images/avatar_developer_1798176339990.jpg';
import avatarOwner from '../assets/images/avatar_owner_1798176338774.jpg';
import avatarStaff1 from '../assets/images/avatar_staff_1_1798176341408.jpg';
import heroOwnerIllustration from '../assets/images/hero_owner_illustration_1798176338379.jpg';

export const BUNDLED_AVATARS = {
  owner: avatarOwner,
  developer: avatarDeveloper,
  staff1: avatarStaff1,
  female1: avatarFemale1,
  female2: avatarFemale2,
  male1: avatarMale1,
  heroOwner: heroOwnerIllustration,
} as const;

export function getPersonAvatarUrl(fullName: string, hint?: string): string {
  const lower = `${fullName} ${hint ?? ''}`.toLowerCase();
  if (lower.includes('budi')) return avatarOwner;
  if (lower.includes('developer') || lower.includes('dev@')) return avatarDeveloper;

  if (/(sari|rina|nina|dewi|kartika|marlina|ayu|putri|citra|maya|siti|lina)/.test(lower)) {
    return /(rina|maya|lina|putri|citra)/.test(lower) ? avatarFemale2 : avatarFemale1;
  }

  if (/(andi|raka|fajar|hendro)/.test(lower)) {
    return avatarStaff1;
  }

  return avatarMale1;
}
