import { ButtonLink } from "../ui";
import { EventsList } from "../components/EventsList";

export function AdminHomeRoute() {
  return (
    <div>
      <div className="admin-page-heading">
        <div>
          <h1>Events</h1>
        </div>
        <ButtonLink to="/admin/events/new" variant="primary" icon="plus">
          New event
        </ButtonLink>
      </div>
      <EventsList />
    </div>
  );
}
