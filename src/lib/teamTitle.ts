/**
 * Splits a "Client: Project" team name so the client can be shown as a label
 * above the project. Only the first ": " separates them, so a project name may
 * contain its own colons. Names without one have no client.
 */
export function splitTeamName(name: string): { client?: string; project: string } {
  const at = name.indexOf(": ");
  if (at <= 0) return { project: name.trim() };
  const client = name.slice(0, at).trim();
  const project = name.slice(at + 2).trim();
  return client && project ? { client, project } : { project: name.trim() };
}
