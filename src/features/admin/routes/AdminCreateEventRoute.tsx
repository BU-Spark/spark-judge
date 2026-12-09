import { Link } from "react-router-dom";
import { Icon } from "../ui";
import { CreateEventForm } from "../workspace/CreateEventForm";
import "../workspace/workspace.css";

export function AdminCreateEventRoute() {
  return (
    <div className="admin-workspace">
      <Link to="/admin" className="admin-back-link">
        <Icon name="arrowLeft" size={16} />
        All events
      </Link>
      <div className="admin-page-heading">
        <div>
          <h1>New event</h1>
          <p>Choose a format and dates. You'll set up the rest in the event's settings.</p>
        </div>
      </div>
      <CreateEventForm />
    </div>
  );
}
