import "../admin.css";
import "../results.css";
import { Outlet, useNavigate } from "react-router-dom";
import { useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { ErrorState } from "../../../components/ui/ErrorState";
import { LoadingState } from "../../../components/ui/LoadingState";

export function AdminShell() {
  const navigate = useNavigate();
  const loggedInUser = useQuery(api.auth.loggedInUser);
  const isAdmin = useQuery(api.events.isUserAdmin);

  if (loggedInUser === undefined || isAdmin === undefined) {
    return <LoadingState label="Checking admin access…" />;
  }

  if (!loggedInUser) {
    return (
      <ErrorState
        title="Sign in required"
        description="Sign in with an admin account to manage events."
      />
    );
  }

  if (!isAdmin) {
    return (
      <ErrorState
        title="Access denied"
        description="You need admin privileges to access this dashboard."
        actionLabel="Back to events"
        onAction={() => void navigate("/")}
      />
    );
  }

  return (
    <div className="admin-shell">
      <Outlet />
    </div>
  );
}
