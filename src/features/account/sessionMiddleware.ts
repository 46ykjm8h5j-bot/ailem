import { createMiddleware } from "@tanstack/react-start";
import { auth } from "@/integrations/firebase/firebase";

export const accountBearer = createMiddleware({ type: "function" }).client(async ({ next }) => {
  await auth.authStateReady();
  const token = await auth.currentUser?.getIdToken();
  return next({
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
});
