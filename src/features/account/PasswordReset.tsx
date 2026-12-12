import { Navigate } from "@tanstack/react-router";

export function PasswordReset() {
  return <Navigate to="/auth" replace />;
}
