# Design tokens

Light theme only. Contrast ratios below were calculated. WCAG AA needs 4.5:1 for normal text and 3:1 for control borders and icons.

## Brand colours (from the logo kit)

| Token | Colour | Contrast on white | Use |
| --- | --- | --- | --- |
| `primary` | `#04685F` | 6.67 | Buttons, links, active menu, focus ring |
| `primary-dark` | `#03645F` | 7.02 | Dark brand surfaces |
| `primary-soft` | `#E6F2F0` | Background | Selected row, active menu. Primary text on it is 5.82 |
| `accent` | `#0DBB8F` | 2.46 | **Decoration only.** Fails for text |
| `leaf` | `#25A26E` | 3.24 | **Decoration only.** Fails for text |

## Neutral colours

| Token | Colour | Contrast on white | Use |
| --- | --- | --- | --- |
| `text` | `#16242B` | 15.89 | Main text |
| `text-muted` | `#5A6A7E` | 5.53 | Secondary text |
| `border-strong` | `#7B8A99` | 3.54 | Input borders |
| `border` | `#D5DEE0` | 1.37 | Dividers only, never the only edge of a control |
| `page` | `#F6F9F9` | Background | Page |
| `surface` | `#FFFFFF` | Background | Cards, tables, dialogs |

## Status colours

Each status has an icon and words as well as colour.

| Status | Text and icon | On white | Soft background | On soft |
| --- | --- | --- | --- | --- |
| Error, expired | `#B42318` | 6.57 | `#FEF1F0` | 5.97 |
| Warning, expiring, low stock | `#8A4B00` | 6.80 | `#FFF6E5` | 6.34 |
| Information | `#1D4ED8` | 6.70 | `#EEF4FF` | 6.07 |

Success messages use normal text, a tick and clear words such as "Bill saved". Brand green alone never means success or "in stock".

## Expiry badges

| State | Text | Colour |
| --- | --- | --- |
| Past its last valid day | "Expired" | Error |
| 0 to 30 days | "12 days left" | Warning, filled |
| 31 to 60 days | "45 days left" | Warning, outline |
| 61 to 90 days | "80 days left" | Neutral, outline |

## Type

Plus Jakarta Sans for English, Noto Sans Devanagari for Nepali. Both are stored in the app.

| Token | Size / line | Weight | Use |
| --- | --- | --- | --- |
| `display` | 32 / 40 | 700 | Bill total |
| `title` | 24 / 32 | 700 | Page title |
| `heading` | 18 / 28 | 600 | Section title |
| `body` | 16 / 24 | 400 | Text and inputs |
| `table` | 14 / 20 | 400 | Table rows |
| `small` | 13 / 20 | 500 | Labels and hints, the smallest size |

- Numbers are right-aligned with equal-width digits. We will check that the font supports them in Phase 1.
- Nepali text needs more height, so its line height is 1.6 or more.
- Money: `Rs 1,25,000.00`.
- Dates: Bikram Sambat first, AD beside it or in a tooltip that also works by keyboard.

## Spacing, shape and size

| Group | Values |
| --- | --- |
| Spacing | 4, 8, 12, 16, 24, 32, 48 px |
| Radius | 6 px controls, 10 px cards and dialogs, full for badges |
| Elevation | None on cards (border instead). One soft shadow for menus and dialogs |
| Control height | 40 px on desktop, 44 px on touch screens |
| Focus ring | 2 px `primary` with a 2 px white gap |
| Motion | 150 ms fades only. None when reduced motion is on |

## Screen sizes

| Name | From | Layout |
| --- | --- | --- |
| Phone | 360 px | Bottom menu. Table rows become labelled cards |
| Tablet | 768 px | Icon side menu |
| Desktop | 1024 px | Side menu with labels |
| Counter | 1280 px | New Sale shows items and payment side by side |

## Logo

| Place | File |
| --- | --- |
| Login and setup | `arogya-full-logo.svg` |
| Desktop header | `arogya-logo-icon.svg` beside `arogya-logo-text.svg` |
| Phone header | `arogya-logo-icon.svg` |
| Favicon and app icon | `arogya-app-icon-gradient.svg`, with PNG copies |
| Receipt | `arogya-logo-monochrome.svg` in black, small, below the shop name |

- Original files stay unchanged in `arogya-logo-kit/`. The app uses copies.
- Load logos with `<img>`. The icon and full logo both use the gradient IDs `icoA` and `icoL`, so inline copies would clash.
- Every SVG contains its own label. The header link is named "Arogya, go to dashboard", and its images have empty `alt` text.
