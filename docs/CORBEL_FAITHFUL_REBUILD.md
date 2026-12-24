# Corbel-faithful PartsFlow Rebuild

## Non-negotiable outcome

Rebuild the PartsFlow presentation layer to closely reproduce the public **Corbel Sales Dashboard** reference by Code And Chill on 21st.dev. This is a structural UI rebuild, not a palette/CSS skin over the legacy screens.

Reference:
- https://news.21st.dev/%40codeandchill/components/corbel-sales-dashboard
- Public interactive preview: https://cdn.21st.dev/codeandchill/corbel-sales-dashboard/default/bundle.1795714248901-c54f4d57-a1b3-4faa-836c-59d5f97b2acd.html

The public reference describes a React/Tailwind dashboard with a complete shell, sidebar navigation, dashboard header, channel/date controls, KPI cards, sales-performance panel, revenue chart, visit heatmap, and settings/palette interactions. Use the actual public preview as the visual authority. Do not treat the short usage snippet as the full design.

## Allowed differences

Only these differences are intentional:
1. PartsFlow-specific labels and synthetic Preview data replace commerce/sales labels and values.
2. The number of cards, table rows, and records follows the PartsFlow test fixtures.
3. Buttons and controls invoke PartsFlow workflows (or isolated Preview mock workflows) rather than commerce actions.
4. Responsive reflow may adapt to PartsFlow's dense operational tables while preserving the reference's visual language.

No Production API, Production database, Supabase, real inventory records, or real customer/vendor data may be used for visual development or E2E tests.

## Rebuild strategy

### A. Shared application frame
- Rebuild desktop and mobile navigation to match the reference's hierarchy, spacing, icon treatment, active/hover/focus states, surfaces, and responsive behavior.
- Rebuild the top workspace bar, account/avatar area, action placement, and settings interactions.
- Define one spacing, typography, radius, border, shadow, and motion scale from the reference.
- Remove the current theme palette picker if it conflicts with the reference's actual settings UI; do not invent multiple visual modes absent from the reference.

### B. Reusable page primitives
Create real React components (not selector-only CSS patches) for:
- Page title and context/actions row
- KPI/metric card
- Bento/grid panel
- Chart panel with legend and period controls
- Activity/summary panel
- Filter/search toolbar
- Data table and mobile record card
- Tabs/segmented controls
- Dropdown/popover
- Dialog/modal and form fields
- Empty, loading, error, and skeleton states
- Toast/confirmation feedback
- Button/icon button and animated interaction states

Every component must be data-driven and preserve semantic HTML, keyboard access, and reduced-motion support.

### C. PartsFlow route adaptation
- Overview: reproduce the reference dashboard composition using synthetic inventory, purchase, withdrawal, safety-stock, and order metrics.
- Stock, History, Safety Stock, Orders, Order Step, Fast Order, PO Balance, Order Status, Spare Sets, Tooling, Gauge Control, Tooling Keys, Screw withdrawal, Cloth Rolls, Machines, Vendors, and Roles: use the same frame, typography, surfaces, cards, controls, table density, filters, dialogs, and motion. Keep the existing domain workflows and permissions.
- Do not force sales-specific chart content onto operational pages. Reuse the reference's visual patterns and composition, with meaningful PartsFlow data.

### D. Synthetic Preview data
- Preview backend only; isolated SQLite and synthetic fixtures.
- Use enough fixtures to show realistic states, multiple KPI cards, populated tables, status variants, image placeholders, empty/loading/error cases, and mobile overflow behavior.
- Add fixtures only to the isolated Preview seed/test setup. Never seed Production or Supabase.
- Preview data may reset when the Render Free service restarts; tests must seed deterministically.

## Engineering constraints
- Preserve existing API contracts, authentication, authorization, data validation, and business workflows.
- No Production settings, packages, migrations, database writes, or deploys.
- No Supabase access or egress.
- No paid services or new recurring costs.
- Desktop, iPhone portrait, iPhone landscape, and tablet widths must be checked.
- Keep all work on this PR branch; never merge without explicit user approval.

## Implementation progress — 2026-12-24
- Shared CorbelMetricCard React component is now used by both desktop and mobile Overview routes.
- Overview metric cards are bound to the existing dashboard API values only (parts, below-minimum stock, and items currently on order); no synthetic numbers are hardcoded in the UI.
- Desktop Overview uses a responsive metric row and bento-style spend/withdrawal content layout; mobile Overview reflows the same components into a two-column metric grid and stacked content.
- Corrected the desktop topbar's negative right margin after E2E measured 11px of horizontal overflow on the Cloth Roll page.
- Full CI validation and visual review for the newest commit remain required; this progress entry does not mark any route complete.

- Gauge Control equipment view now uses the shared Corbel metric-card component for total, available, and borrowed equipment counts derived from the existing `/tools/` response; no new API fields or backend behavior were introduced.
- Desktop and mobile Safety Stock now share Corbel metric cards for low-stock parts, low-stock tooling, and the current selection count. Values derive from the existing Safety Stock and Tooling responses and local selection state; ordering actions, filters, permissions, and API contracts are unchanged.
- Desktop and mobile Stock pages now use the same Corbel metric-card component for total parts, below-Min stock, and currently ordered safety-stock items. The Order card is permission-gated on both layouts; all values still come from the existing dashboard API.

## Implementation progress — 2026-12-24 (structural rebuild pass)
- Added `frontend/src/corbel-faithful-rebuild.css` as a dedicated structural layer, loaded last so the Corbel geometry is not diluted by earlier legacy theme layers.
- Desktop shell now has an explicit 248px navigation rail, taller navigation rhythm, sticky translucent workspace header, and a centered bounded content canvas.
- Shared page hierarchy now uses larger page titles, wider work surfaces, larger control sizing, and consistent table/panel geometry.
- Overview JSX now has a dedicated dashboard composition root. Its KPI area uses a responsive 3-column desktop / 2-column mobile layout, while the spend and withdrawal panels form a two-column desktop bento layout and stack on mobile.
- Added staggered route/card entrance motion, panel hover elevation, KPI lift interactions, and reduced-motion fallbacks.
- This is the first actual geometry/composition pass, not a declaration that every route already matches the reference. Remaining routes still require per-page composition and visual comparison against the live Corbel reference.

## Acceptance criteria
1. Compare the rendered Preview side-by-side with the public reference at matched desktop and mobile viewport sizes.
2. Shared frame and reusable components match reference geometry, hierarchy, typography, colors, radii, borders, shadows, and interaction timing as closely as possible.
3. Each PartsFlow route uses the rebuilt components; no page is considered complete merely because it inherits global CSS.
4. Every existing workflow remains functional against synthetic Preview fixtures.
5. E2E tests cover desktop and mobile navigation, forms, dialogs, filters, table/card actions, keyboard dismissal, and responsive overflow.
6. CI is green; visual review is complete; no Production/Supabase calls occurred.
7. PR remains unmerged until the user reviews and explicitly approves.

- Audited the actual React desktop shell against the legacy base CSS and found that the sidebar was still configured off-canvas by default; the previous width-only override did not create a true persistent desktop rail. Corrected the desktop shell to pin the 248px sidebar open, reserve its column in the workspace, remove the desktop hamburger/backdrop, and keep the workspace content full-width within the remaining area. This is a structural shell correction; it does not change routes, permissions, or data behavior.
- Removed route-root animation from the main content layer to avoid creating a stacking/containing context that can interfere with fixed dialogs and overlays. Motion remains on individual interactive surfaces and cards.

- Added dedicated React composition roots for desktop Stock, History, Safety Stock, and Orders routes; route-specific CSS now controls their metric grids, month navigation, filter/action toolbars, table work surfaces, and mobile reflow. Existing page data requests, permissions, filters, row actions, and modal workflows remain in place. These routes are in structural progress and are not yet accepted as visually complete.
