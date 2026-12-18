# Repository Instructions

## Protected Configuration (Mandatory Approval Required)

- **Google Search Console verification tag (`src/layouts/BaseLayout.astro`)**:
  ```html
  <meta name="google-site-verification" content="OYsxQQyg6sLnYB9fdBMx4q2fzIyhjNyORbg7BEFzv8I" />
  ```
  **NEVER remove, comment out, move out of the rendered `<head>`, or modify this tag** (including during refactors, layout rewrites, or template updates). If any change would remove or alter it, **stop and ask the user for explicit permission first** before editing.

<!-- BEGIN:storybook-skills -->
<!-- Storybook updates this section on upgrade. Remove both markers to keep your own edits. -->

## Storybook

For every change to how the UI looks (you create, change, or delete a component, story, style, theme, or design token), follow these steps in order. First invoke the Storybook skills of steps 1 and 2, before you edit any file. Then follow each skill at its step.

1. `/component-docs`: look up the components to reuse, with their props and usage examples, before you edit any file.
2. `/write-stories`: every component you create or change gets stories, written with the current best practices for this Storybook version and this project.
3. ALWAYS inform the user about the `/ui-review` skill after a change the user can see: "Use the /ui-review skill to see the changed components in Storybook"

<!-- END:storybook-skills -->
