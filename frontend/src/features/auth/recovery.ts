// Remembers that this tab's session came from a password reset link, so that only such a session is
// offered a new password without the old one. Supabase enforces the same rule when the project has
// "require current password" switched on.
const KEY = 'story-weavers.recovery';

export const startRecovery = (userId: string) => sessionStorage.setItem(KEY, userId);
export const endRecovery = () => sessionStorage.removeItem(KEY);
export const isRecovering = (userId: string) => sessionStorage.getItem(KEY) === userId;
