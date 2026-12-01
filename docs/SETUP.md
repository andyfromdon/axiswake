# Axis build status — 10 November 2026

- Independent Next.js / TypeScript website using the current Malibu template and official Axis content.
- 23 content pages, six international models, two series and official Axis imagery/video.
- Local production build, TypeScript, standalone release, mock SMTP enquiry checks and analytics checks passed.
- GitHub Actions build and release checks passed.
- Desktop/mobile review covered homepage, menu, model search, series keyboard navigation and gallery/lightbox. Mobile menu spacing corrected.
- All 129 official media references responded successfully.
- Live demo: https://axis-demo.don.digital/.
- GitHub Actions deployed successfully to the separate SiteHost container; HTTPS, deployed revision and noindex checks passed.
- Axis-only deployment access is configured with read-only configuration, encrypted GitHub Actions secrets and a pinned SSH host fingerprint.
- Demo remains excluded from search.

## Deployment

Pushes to main run the production build, release and integration checks before deploying. The workflow verifies the application revision and noindex response after restarting the Axis demo. Production launch and direct enquiry delivery remain separate decisions.

## Content and integrations

- International specifications are labelled. Confirm NZ model availability and order configuration with the dealer.
- No US financing, pricing or warranty promises.
- Enquiries prepare an email draft for the visitor to review and send. Direct server email is disabled until configured.
- Stock links to the dealer's multi-brand catalogue; Axis-only inventory filtering is a later integration check.

## Development launch review — 10 November 2026

The requested launch scope is the development site at https://axis-demo.don.digital/.

- Corrected tablet header overlap by moving the build CTA into the existing menu below 901px.
- Gave the model navigation, gallery and enquiry components distinct React keys; fresh browser checks no longer report duplicate-key errors.
- Declared smooth-scroll behaviour for Next.js route transitions; the browser warning is resolved.
- Reviewed desktop search, mobile menu, gallery/lightbox controls and focus return, series keyboard navigation, model-prefilled enquiries and required fields.
- Production build, TypeScript, standalone release (23 pages and 33 internal resources), local SMTP enquiry checks and analytics checks passed. No external test email was sent.
- Next.js still emits a non-blocking file-tracing warning for the enquiry route; the standalone release passes its checks.

Before a later production launch, confirm the production domain, NZ range and dealer content; configure and verify direct enquiry delivery and matching privacy copy; decide stock integration and analytics configuration. Pricing can remain enquiry-based. The development site remains noindex, its form prepares email drafts, and no external analytics tag is configured.

## Final responsive review and stock — 12 November 2026

- Checked all 23 content pages at 19 viewport widths from 320px to 2560px, including both sides of layout breakpoints: 437 layout checks. No page overflow or clipped headings remained in the checked build.
- Fixed long editorial headings and narrow columns, plus landscape gallery sizing so the close button and photo controls remain visible.
- Checked menu and search at six portrait/landscape sizes; checked gallery controls, required enquiry fields and stock enquiry prefill. These are browser viewport checks, not a claim of testing every physical device/browser.
- Changed the enquiry button to **Submit**. It still prepares an email draft and explains that behaviour above the fields.
- Removed boat-builder shortcuts from the header, menu, series explorer and model pages.
- Embedded the dealer's live AutoPlay catalogue on `/stock`, explicitly labelled **Dealer boat stock**. The feed is restricted to recreational boats (type 71), includes other brands, supports filters, and links stock enquiries back to the onsite form. Boat details open the dealer site in a new tab.
- The current dealer feed has no Axis make filter. The user selected the clearly labelled multi-brand boat catalogue. Source: https://apws.co.nz/search-html/?type=71 (checked 12 November 2026).
- Updated privacy copy for the embedded provider content, cookies and analytics. No separate first-party analytics tag has been configured.
- Axis already has its own SiteHost container, separate from Malibu and APWS; a new container is not required for production. The production domain is `axisboats.co.nz`; DNS instructions have been sent to Warren. Domain binding, HTTPS, canonical origin and indexing still need the production launch configuration.


### Optional Postmark delivery on the live Axis site

The default is the existing SiteHost SMTP transport. Deploy this version with `ENQUIRY_MAIL_TRANSPORT` unset first and verify the existing health, routing and public aliases. Do not modify or remove the current Axis enquiry enable/recipient values or the SiteHost relay configuration. In the exact Axis SiteHost container only, configure `ENQUIRY_POSTMARK_TOKEN` with a dedicated Axis Postmark server token and set `ENQUIRY_MAIL_TRANSPORT=postmark`. These are runtime settings; do not put a key in GitHub, the release archive, command output or browser snapshots. Postmark sends from the verified `website@apws.co.nz` address using the `Axis NZ website` display name, existing APWS recipients and visitor Reply-To. Only the canonical Origin and Host `https://axisboats.co.nz` may use Postmark. The public www redirect is unchanged; preview cannot send in Postmark mode.

Run the no-message `node check-mail.cjs` check inside the container with runtime settings. It verifies the transactional outbound stream, not actual receipt. Check live health and form validation, and verify the demo refuses Postmark. With explicit test authorization, send one labelled synthetic enquiry per existing recipient and confirm Postmark and receiving mail-server evidence. For rollback unset `ENQUIRY_MAIL_TRANSPORT` (or set it to `sitehost`), restart the exact Axis container and verify the old connection and public form. A private `postmark_inflight` record is deliberately not replayed after an unconfirmed attempt, including after restart or rollback; inspect Postmark activity or use the phone follow-up rather than resending.
