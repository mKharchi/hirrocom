# Hirrocom responsive frontend redesign

## Summary

Refresh the existing app into a clear, mobile-friendly workspace for its two roles: **Administration** and **Commercial**. Keep the current login, permissions, data flows, and management features connected to the backend.

## Implementation changes

- Set a consistent black, white, and red visual system with Urbanist typography, shared spacing, and clear styles for forms, tables, cards, buttons, and status badges.
- Add branded desktop sidebars for both roles, with role-specific navigation and active-page states. On phones, use a slide-out menu with an accessible toggle and backdrop; close it when a user selects a section.
- Redesign the login screen to feature Hirrocom and clearly introduce the Administration and Commercial workspaces alongside the existing sign-in form.
- Apply the new layout and styling to the existing user, product, order, and commercial catalog screens. Preserve their current actions and backend behavior.

## Validation

- Check the login and each role’s sections at desktop and phone widths, including the slide-out menu, tables, forms, and product catalog.
- Run the project’s lint and build checks after implementation.

## Assumptions

- “The two sides” means the existing **ADMIN** and **COMMERCIAL** roles.
- The app’s current French interface and management workflows remain in place.
- This is a frontend redesign; no new backend endpoints or data model changes are planned.
