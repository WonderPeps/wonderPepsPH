# Wonder Peps PH — No-Code Admin Edition

This version lets you edit the shop without touching code.

## You can change from admin.html
- shop name
- logo image link
- homepage title and subtitle
- Facebook and TikTok links
- shipping labels
- product names
- prices
- stock
- descriptions
- product image links
- add/edit/delete products

## Important limitation
Changes are saved in the same browser/device using localStorage.
They are not shared to other devices yet.

The next upgrade is Supabase for:
- secure admin login
- online products
- online orders
- online image storage
- editing from any device

## Product Options & Add-ons

The storefront and admin dashboard use the existing Supabase integration. Review `product-options-addons.sql` against the target project's live schema and manually run it in the Supabase Dashboard SQL Editor; it is not run by the website or deployment. For a database that already has the base migration, apply `product-options-checkout-order-ref-fix.sql` to correct ambiguous checkout-key lookups and `product-options-addon-quantity-fix.sql` to add validated per-product-unit add-on quantities to the existing order RPC. For transactional, retry-safe option-group and add-on saves, also manually run `product-options-addons-atomic-save.sql` after the base migration. Test the migrations and admin authorization in staging first. In particular, confirm the deployed `public.is_admin()` function, existing order-table policies/triggers, and order-to-sales reporting before applying them to production.

Deploy the `add-and-option-system` branch as a Vercel Preview and test against a non-production Supabase project. Existing storefront code can continue placing orders for products without assigned options/add-ons, but do not assign required groups until the feature storefront is deployed. Do not merge the branch into `main` until the preview and database setup have been verified.

Paid add-ons are included once in the validated order subtotal and item line totals. The checked-in sales tracker reads `sales_records` and does not automatically import storefront orders; verify any database-side sales synchronization separately before relying on the tracker for these orders.

