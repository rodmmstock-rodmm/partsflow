---
name: partsflow-design
description: Design, implement, and review the PartsFlow web app using the Corbel-inspired global design system. Use for UI audits, visual redesigns, responsive polish, accessibility, motion, and frontend presentation changes while preserving existing business behavior and data.
---

# PartsFlow Design Skill

## Mission

Make PartsFlow a polished, production-ready inventory and operations application using one coherent Corbel-inspired design system across every current and future page. Adapt the reference to real warehouse, stock, purchasing, and operations work; do not copy sales-specific content or invent data.

Primary reference: https://21st.dev/@codeandchill/components/corbel-sales-dashboard

The public listing describes an interactive dashboard with live palette settings and identifies React, Tailwind, Motion, and lucide-react. The listing says the component's full source is available with a free account. Use only public demo/source details that can actually be inspected; never claim to have inspected gated source or undocumented behavior.

## Non-negotiable project safeguards

- Never commit directly to `main`. Work on a clearly named feature branch and open a pull request for the owner to review and merge.
- Keep changes scoped to the requested task. Prefer small, reviewable diffs.
- Preserve existing data, database schema, Supabase configuration, authentication, authorization, routes, API contracts, validation, calculations, inventory rules, and user workflows.
- Do not remove, rename, reorder in a meaning-changing way, or hide fields, actions, columns, statuses, or information unless the user explicitly requests it.
- Do not replace real data with mock data, add fake metrics, or make up loading/success states.
- Do not run migrations or make Production settings, package, spend-cap, database, or data changes without explicit approval.
- Do not add paid services or subscriptions. Any new package must be open-source, justified, version-pinned in the lockfile, and reviewed for bundle/performance impact.
- Do not claim a build, test, deployment, or visual check passed unless it was actually run and observed.
- Do not run write tests against a Preview that points to the Production Render API. Use isolated CI fixtures or a genuinely isolated backend for write testing.

## Visual direction

### Core character
- Corbel-inspired soft pastel interface with a polished, approachable, modern character.
- Provide coordinated palette families inspired by the public Corbel example (mono, pastel, ocean, sage), while preserving clear semantic colors and accessible contrast.
- Use refined typography that supports Thai and Latin text, disciplined rounded geometry, clear spacing, layered surfaces, and subtle depth.
- Adapt visual patterns to the operational context; prioritize clarity, speed, trust, and information density over decoration.
- Use a consistent icon language and existing project assets unless a new open-source icon dependency is explicitly approved.
- Apply the design system to every current page and require it for every future page.

### Layout and hierarchy
- Establish a consistent app shell, page title, supporting context, primary actions, and task content.
- Use a responsive navigation system with coherent desktop sidebar and mobile navigation behavior.
- Keep spacing systematic and operationally efficient. Avoid cramped controls and oversized empty areas.
- Align labels, inputs, buttons, totals, and table columns deliberately.
- Keep important actions discoverable without competing with the data.
- Use consistent panels, dividers, cards, and section hierarchy; avoid unnecessary nested containers.

### Typography
- Use a consistent type scale for page titles, section headings, body text, labels, metadata, and tabular values.
- Maintain readable Thai and Latin text, appropriate line-height, and clear numeric alignment.
- Avoid tiny low-contrast helper text, overly bold body copy, and inconsistent font weights.

### Color and theme settings
- Centralize design tokens for palette, light/dark appearance, semantic status colors, typography, spacing, radii, borders, shadows, and elevation.
- Theme selection must work consistently across all routes and shared components.
- Palette changes must never change status meaning or reduce text/control contrast.
- Theme preference persistence must not require a backend/schema change for a visual-only task.
- Never communicate status by color alone; retain text, icon, or another clear cue.
- Ensure contrast in normal, hover, focus, disabled, loading, error, and selected states.

### Motion and transitions
- Study and adapt the public Corbel motion language for page entry, navigation, cards, charts, dialogs, drawers, tabs, dropdowns, hover/press feedback, loading, and success/error feedback.
- Use purposeful, consistent, interruptible motion that reinforces hierarchy and state changes.
- Avoid delaying operational tasks, masking data changes, or animating large tables row-by-row on each refresh.
- Respect `prefers-reduced-motion` with immediate or low-motion equivalents.
- Keep animation performant on mobile and avoid decorative auto-play that consumes resources.
- Do not claim to reproduce exact reference animations unless they were directly inspected.

### Tables and inventory data
- Treat tables and operational data as first-class UI, not decoration.
- Preserve every existing field and action unless the user explicitly requests a change.
- Use clear column headers, consistent row heights, readable numbers, sensible alignment, and restrained row separators or zebra striping.
- Avoid excessive cell padding that forces unnecessary horizontal scrolling.
- On mobile, choose a deliberate responsive strategy without silently dropping information.
- Keep empty, loading, error, and no-results states clear and consistent.

### Forms and actions
- Group related fields and use consistent label, input, help text, validation, and spacing patterns.
- Make primary, secondary, destructive, and disabled actions visually distinct.
- Preserve submit behavior, validation, confirmation behavior, button labels, and save semantics during visual-only work.
- Make focus states visible and ensure controls are usable by keyboard and touch.

### Navigation and responsive behavior
- Keep active navigation states clear but restrained.
- Maintain a consistent shell, page padding, and heading hierarchy across screens.
- Test narrow mobile widths, tablet widths, desktop layouts, iPhone portrait, and iPhone landscape.
- Check for clipping, overlapping controls, unreadable tables, off-screen actions, and awkward line wrapping.
- Prefer responsive layout changes over shrinking everything uniformly.
- Keep touch targets comfortably usable and preserve access to all existing functions.

## Workflow

1. **Understand before editing**
   - Inspect the relevant page, shared layout, mobile shell, theme/style entry points, and existing component conventions.
   - Trace current UI state and user actions enough to avoid changing behavior accidentally.
   - Inventory style imports and CSS cascade conflicts before adding global styles.
2. **Audit**
   - Note hierarchy, spacing, alignment, typography, color, component consistency, motion, responsiveness, accessibility, and data visibility.
   - Prioritize issues by user impact rather than novelty.
3. **Plan**
   - State intended visual changes and list what remains untouched.
   - Prefer centralized tokens and shared components; avoid broad global selectors when scoped styles are safer.
4. **Implement**
   - Make the smallest coherent change.
   - Reuse established components and approved tokens.
   - Avoid one-off styling when a shared pattern is appropriate, but do not force unrelated pages into an unsuitable abstraction.
5. **Verify**
   - Run available lint, type-check, build, and relevant tests when the environment supports them.
   - Inspect desktop and mobile views if a browser or safe preview is available.
   - Check console/build output where possible.
   - Review the diff for accidental behavior, content, dependency, or data changes.
   - Clearly disclose checks that could not be run.
6. **Deliver**
   - Open a pull request targeting `main`; never merge it on the user's behalf unless explicitly instructed.
   - Summarize changed files, visual impact, behavior intentionally preserved, checks performed, and known limitations.
   - Provide a verified preview URL only if one is actually available.

## Definition of done

- Every current page follows the global Corbel-inspired design system.
- The design system is documented and required for future pages.
- Content and operational information remain complete and understandable.
- Existing interactions and business logic remain unchanged.
- Desktop, tablet, iPhone portrait, and iPhone landscape layouts are considered.
- Theme settings and motion behave consistently and accessibly.
- Contrast, focus, and control states are usable.
- The diff is scoped, understandable, and free of unrelated edits.
- Validation status is reported honestly.
- Work is available through a reviewable pull request, not a direct commit to `main`.

## Review checklist

- [ ] All current and future pages use the same design tokens and component patterns.
- [ ] Corbel-inspired palettes and light/dark appearance retain accessible contrast.
- [ ] Motion is purposeful, performant, and reduced-motion aware.
- [ ] Page title, actions, and data have a clear visual hierarchy.
- [ ] Spacing, typography, colors, controls, and icons are consistent.
- [ ] All original data, fields, actions, and statuses remain present.
- [ ] Tables remain readable and usable on small screens.
- [ ] Keyboard focus, contrast, and touch targets are usable.
- [ ] No database, API, auth, route, or business-logic changes in a visual-only task.
- [ ] No paid services or unapproved production changes are introduced.
- [ ] Relevant checks were run, or unavailable checks are disclosed.
- [ ] Changes are on a feature branch and a PR is open for owner review.
