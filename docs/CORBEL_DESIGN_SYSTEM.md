# PartsFlow Corbel-Inspired Design System

Status: approved direction; implementation to be delivered incrementally through reviewable PRs.

## Reference

Primary reference: https://21st.dev/@codeandchill/components/corbel-sales-dashboard

The public 21st.dev listing describes Corbel as a clickable sales dashboard with revenue, goal gauge, visit heatmap, orders, and live palette settings. The public usage example shows a React component with `storeName`, `ownerName`, `palette`, and `theme` props. The listing identifies React, Tailwind, Motion, and lucide-react as its stack/dependencies and states that the component's own full source is available with a free account. PartsFlow may use the publicly inspectable demo and documented behavior as reference; do not claim to have inspected gated source or undocumented interactions.

## Product direction

Apply one coherent Corbel-inspired design language to every existing PartsFlow page and every future page. This is a complete visual redesign, not a dashboard-only reskin. Adapt patterns to warehouse and purchasing workflows rather than copying sales-specific content or inventing data.

Target character:
- Soft, polished, friendly pastel surfaces with strong information hierarchy.
- Pastel palette families inspired by Corbel (mono, pastel, ocean, sage), with accessible semantic colors.
- Rounded but disciplined geometry, layered panels, clear spacing, and refined typography suitable for Thai and Latin content.
- Consistent icon language; use the project's existing icon assets unless an approved dependency is introduced.
- Responsive shell and components for desktop, tablet, iPhone portrait, and iPhone landscape.

## Global theme and settings

Create centralized design tokens for:
- Color palettes and semantic status colors.
- Light/dark appearance.
- Typography, type scale, spacing, radii, borders, shadows, and elevation.
- Focus, hover, pressed, selected, disabled, loading, success, warning, and error states.

Theme settings should be centralized and consistently applied across all routes. Palette selection must not change status meaning or reduce contrast. Persistence behavior and settings UI must be designed without introducing a backend/schema change for a visual-only task; prefer a safe client-side preference mechanism compatible with the current app.

## Motion and transitions

Study and adapt Corbel's motion language across:
- Initial page/screen entry and staggered content reveal.
- Route/page transitions.
- Sidebar, navigation selection, tabs, dropdowns, popovers, dialogs, and drawers.
- Hover, press, focus, selection, and feedback micro-interactions.
- KPI and chart entrance/update animations, skeleton/loading transitions, and success/error feedback.

Motion must be purposeful, consistent, interruptible, and performant. Avoid animation that delays operational tasks or disguises data changes. Respect `prefers-reduced-motion`; provide immediate or low-motion equivalents. Do not animate large tables row-by-row on every data refresh. Avoid auto-playing decorative motion.

## PartsFlow adaptation map

- App shell: navigation, sidebar, mobile navigation, page header, global settings.
- Overview/Dashboard: KPI cards, charts, status summaries, quick navigation; only real data.
- Stock/Inventory: dense, readable data tables, filters, search, images, part detail and actions.
- History and Safety Stock: timelines, statuses, date controls, compact data presentation.
- Order, Order Step, Fast Order, PO Balance, RFQ: workflow stages, month navigation, tables, dialogs, status indicators and forms.
- Tooling, Gauge Control, Tooling Keys, Screw withdrawal, Cloth Rolls: operational cards and tables with clear action feedback.
- Settings, Roles, Vendors, Machines: forms and management lists using the same shared components.
- Login and all future pages: same theme tokens, component primitives, responsive rules and motion conventions.

## Non-negotiable behavior and safety

- Preserve every existing route, field, action, permission, API contract, validation rule, calculation, inventory rule, and user workflow unless separately approved.
- Never replace live data with mock data or add fabricated metrics.
- No database, Supabase, API, authentication, production setting, or migration changes in visual-only work.
- Do not add paid services or subscriptions. Any new package must be open-source, justified, version-pinned in the lockfile, and reviewed for bundle/performance impact.
- Work on a feature branch and open a PR; never commit directly to main.
- Do not merge or deploy without the user's explicit approval.
- Do not run write tests against a Preview that points to the Production Render API. The currently documented Preview environment shares the production API target; use isolated CI fixtures or a genuinely isolated backend for write testing.

## Implementation strategy

1. Inventory all routes, desktop/mobile shells, shared components, and style imports.
2. Consolidate visual tokens and resolve CSS cascade conflicts before page-by-page redesign.
3. Build shared primitives and app-shell patterns (navigation, buttons, cards, inputs, tables, dialogs, feedback, theme settings).
4. Implement and verify one representative page on desktop and mobile before scaling the pattern.
5. Migrate every page, including mobile-specific implementations, without removing information or actions.
6. Audit transitions and animations by interaction type; verify reduced-motion behavior.
7. Run build, existing tests, responsive/browser checks, and a behavior regression checklist.
8. Deliver small reviewable PRs with screenshots/preview evidence when a safe preview environment exists.

## Acceptance checklist

- [ ] All existing and future pages use the centralized design system.
- [ ] Corbel-inspired palette and theme settings work consistently across routes.
- [ ] Desktop, tablet, iPhone portrait, and iPhone landscape layouts are checked.
- [ ] All existing data, actions, permissions, fields, and workflows remain available.
- [ ] Motion is consistent, purposeful, performant, and reduced-motion aware.
- [ ] Tables and operational forms remain efficient for daily use.
- [ ] No Production database/API writes or schema changes are introduced.
- [ ] Build and relevant regression checks are run and accurately reported.
- [ ] Changes are delivered through reviewable PRs and are not merged without approval.
