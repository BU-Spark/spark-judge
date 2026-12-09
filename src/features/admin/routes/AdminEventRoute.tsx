import { Navigate, useParams } from "react-router-dom";
import type { Id } from "../../../../convex/_generated/dataModel";
import { UnavailablePage, isConvexIdShape } from "../../../components/RouteFallbacks";
import { EventWorkspace } from "../workspace/EventWorkspace";

export function AdminEventRoute() {
  const { eventId } = useParams<{ eventId: string }>();

  if (!eventId) {
    return <Navigate to="/admin" replace />;
  }

  if (!isConvexIdShape(eventId)) {
    return (
      <UnavailablePage
        title="Event link isn't valid"
        description="This admin link is incomplete or mistyped. Return to your events to open it again."
        backTo="/admin"
        backLabel="Back to admin events"
      />
    );
  }

  return <EventWorkspace key={eventId} eventId={eventId as Id<"events">} />;
}
