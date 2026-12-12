/** Design-preview form checks for the sign-in screens. Nothing is sent anywhere. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const validEmail = (v: string) => EMAIL_RE.test(v.trim());
export const validPassword = (v: string) => v.length >= 8;
export const validCode = (v: string) => /^[A-Za-z0-9]{6}$/.test(v.trim());
