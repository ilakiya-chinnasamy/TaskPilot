# TaskPilot features

## Client portal

TaskPilot supports a `client` workspace-membership role for external client
accounts. A client does not receive workspace-wide project or membership access.
An owner or admin grants access to a specific project by inviting an existing
active account by username or email. Each grant is stored against that project
and user, can be removed by an owner/admin, and is recorded in the workspace
activity feed.

Clients can read only the projects explicitly granted to them through
`GET /api/client/projects/` and `GET /api/client/projects/<project-id>/`.
An ungranted project returns 404, including projects in the same workspace and
other workspaces. Client project responses use explicit allow-listed serializers
and include:

- Project name, description, status, due date, progress percentage, and task
  counts grouped by status.
- Public milestones and client-facing status updates.
- A delay-risk level and plain-English reason only when the project owner/admin
  enables **Show delivery-risk estimate**. The client explanation is derived
  only from aggregate progress and schedule information.
- Optionally, a read-only task list when **Share the read-only task list** is
  enabled. Each task exposes only its title, status, and due date.

Owners and admins can invite/remove clients and control the two sharing options
from the project client-access panel. Owners, admins, and members can post
client-facing updates; each update is visible to project clients and generates a
notification for each currently granted client. Viewers can read a project's
updates but cannot post them.

Clients cannot read or write workspace lists, team data, project CRUD/boards,
tasks or task details, comments, activity feeds, analytics, reports, other users'
notifications, AI insights, the assistant, or ML proposals. They can read only
their own notifications for client updates attached to a currently granted
project. Their only write operation is marking those notifications read.

The risk and task-list sharing switches default to off. Hiding a task list does
not affect project progress or status counts shown in the portal.
