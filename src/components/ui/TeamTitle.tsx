import type { ReactNode } from "react";
import { splitTeamName } from "../../lib/teamTitle";
import "./TeamTitle.css";

/**
 * A team name with its client, if any, as a small label above the project.
 * Screen readers hear "Client: Project", the same as the stored name.
 */
export function TeamTitle({
  name,
  wrap = (project) => project,
}: {
  name: string;
  /** Wraps the project part, e.g. in a link, so the label stays outside it. */
  wrap?: (project: ReactNode) => ReactNode;
}) {
  const { client, project } = splitTeamName(name);
  return (
    <>
      {client && (
        <span className="team-title-client">
          {client}
          <span className="sr-only">: </span>
        </span>
      )}
      <span className="team-title-project">{wrap(project)}</span>
    </>
  );
}
