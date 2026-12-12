# Features

## Client portal

### Access and role boundaries

- An owner or admin grants access to a registered, active user from an individual
  project's **Client access** panel. The grant is specific to one project.
- Client accounts receive the `client` workspace membership role only to identify
  the restricted account; this does not grant workspace access.
- The client-project API lists only explicitly granted projects. Requesting an
  ungranted project returns 404.
- Client accounts are denied access to the regular workspace and project APIs,
  tasks, team data, analytics, activity, AI assistant, AI insights, and ML insights.
- A client can read only their own notifications and mark those notifications read.
  Other users' notifications and notification updates are inaccessible.
- Client access can be removed per project. If the user has no remaining client
  grants in that workspace, the client membership record is removed as well.

### Client-visible project data

The dedicated portal response uses an explicit allow-list. It contains:

- Project name, description, status, due date, and progress percentage
- Task counts by status (counts only)
- Public milestones, containing only title, status, and due date
- Client updates, containing only title, message, and creation time

Two project settings control optional information. Both default to **off**:

- **Show risk to client:** shows the saved delay-risk model's low/medium/high
  level and a short explanation of contributing delivery signals. The score is a
  decision-support estimate, not a delivery guarantee.
- **Share task list with client:** shows each task's title, status, and due date
  only. Assignee, task description, comments, dependencies, and activity are not
  included.

No client response includes internal project priority, workspace membership,
assignees, team workload, task comments, activity history, model probabilities, or
other internal project/task fields.

### Team-facing client updates

Owners, admins, and members can post client-facing status updates. Each update is
included in the project's portal feed and creates a notification for every client
granted access to that project. Owners/admins can invite or remove project clients,
change the two visibility settings, and manage public milestones from the project
page.
