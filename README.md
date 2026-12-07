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

The storefront and admin dashboard use the existing Supabase integration. The standalone `remove-customer-account-gate.sql` migration assumes the existing Options & Add-ons schema, order tables, and `public.is_admin()` function are already installed. It includes the latest validated order RPC, so separate `product-options-checkout-order-ref-fix.sql`, `product-options-addon-quantity-fix.sql`, and catalog-security migrations are not prerequisites. It replaces the product, variant, menu, discount, and shipping policies with visible/active guest reads and admin-only management, removes the abandoned catalog gates, restores guest execution of the current Options & Add-ons order RPC, and limits anonymous product/variant/discount reads to public columns. Non-admin authenticated sessions intentionally do not receive catalog rows; admin sessions retain access through `public.is_admin()`. Customer profiles, orders, expenses, payment settings, and Options & Add-ons policies/data are not modified. Deploy storefront code using explicit product and variant column selections before applying it: `main` currently uses `select("*")` for those tables and is incompatible with the restricted anonymous column grants, while `add-and-option-system` uses explicit selections. Keep `storefront-public-catalog-access.sql` separate for future review; do not apply both migrations. For transactional, retry-safe option-group and add-on saves, `product-options-addons-atomic-save.sql` remains a separate optional admin-save enhancement. Test the standalone migration and admin authorization in staging first. Confirm the deployed `public.is_admin()` function and verify guest checkout, admin catalog/shipping management, payment settings, and existing order workflows before production.

Deploy the `add-and-option-system` branch as a Vercel Preview and test against a non-production Supabase project. Existing storefront code can continue placing orders for products without assigned options/add-ons, but do not assign required groups until the feature storefront is deployed. Do not merge the branch into `main` until the preview and database setup have been verified.

Paid add-ons are included once in the validated order subtotal and item line totals. The checked-in sales tracker reads `sales_records` and does not automatically import storefront orders; verify any database-side sales synchronization separately before relying on the tracker for these orders.

