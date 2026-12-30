# Deploy and Host HeyForm on Railway

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/heyform-server?referralCode=sLjDXb&utm_medium=integration&utm_source=button&utm_campaign=heyform-server)

[HeyForm](https://github.com/heyform/heyform) is an open-source form builder for conversational forms: surveys, quizzes, polls, sign-ups and contact forms that ask one question at a time. You build them by drag and drop, add conditional logic and your own theme, share a link or embed them in a site, and read the answers and drop-off rates in the same place. This template runs HeyForm 3.0.8 from the pinned official image, with the owner's account ready to use.

## About Hosting HeyForm

- **Closed to strangers from the start.** A new HeyForm lets anyone who finds the address sign up. Here the owner's account is created before the site opens and sign-up is closed. People you invite can still join.
- **Three services, wired together.** HeyForm, MongoDB for forms and answers, and Redis for sessions and background jobs. MongoDB and Redis stay on the private network.
- **Uploads are kept.** Images and files that visitors attach are stored on a volume, so they survive redeploys.
- **A clear page instead of a crash loop.** If a variable is wrong or a database can't be reached, the site says what to fix and leaves your data alone.

## Common Use Cases

- Customer surveys, feedback forms and quizzes on your own domain
- Contact, booking and application forms embedded in a website
- Collecting answers that should stay in your own database

## Dependencies for HeyForm Hosting

- MongoDB 8 and Redis 8, both included

### Deployment Dependencies

- [HeyForm source on GitHub](https://github.com/heyform/heyform)
- [HeyForm documentation](https://docs.heyform.net)
- [Template source on GitHub](https://github.com/two-workspaces/heyform-server)

### Implementation Details

**Sign in.** Set `ADMIN_EMAIL` to your address when you deploy. When the first deploy has finished, open the HeyForm service's domain and sign in with that address and `ADMIN_PASSWORD` from the service's **Variables** tab. Those two are only used on the first boot; change the password later in your account settings.

**Create a form.** Make a workspace, start a form from scratch or from a template, and press **Publish**. The form has its own public link, and visitors don't need an account.

**Add people.** Open your workspace's member page and send them the invitation link. They can create an account through it although sign-up is closed. To open sign-up for everyone, set `APP_DISABLE_REGISTRATION` to `false`.

**Email.** Fill in the `SMTP_*` variables for password resets, invitations by email and notifications about new answers. Railway allows outbound SMTP on the Pro plan only. Without email there is no password reset, so keep the owner's password somewhere safe. Webhooks and the other integrations work on every plan.

**Custom domain.** Add it to the HeyForm service in Railway, set `APP_HOMEPAGE_URL` to `https://your-domain`, and redeploy.

**Memory and cost.** In our tests HeyForm used about 270 MB and the three services together 0.6 to 0.9 GB, roughly $6 to $9 a month at Railway's price of $10 per GB, plus a little CPU and storage. It also fits plans with 0.5 GB per service.

**Backups.** Forms and answers are in MongoDB, uploaded files on the HeyForm volume. Turn on Railway's volume backups for both, and keep a copy of `INTEGRATION_ENCRYPTION_KEY`: without it a restored database can't unlock the credentials of connected services.

Notes and limits:

- HeyForm stores the visitor's IP address with each answer. `DISABLE_SUBMISSION_IP=true` turns that off.
- Forms load fonts from Google by default. `ENABLE_GOOGLE_FONTS=false` turns that off.
- Uploads are limited to 10 MB per file. `UPLOAD_FILE_SIZE` (in bytes) changes that.
- This template is independent of the HeyForm project. HeyForm is licensed under AGPL-3.0, and this template's wrapper files under MIT.

## Why Deploy HeyForm on Railway?

Railway is a singular platform to deploy your infrastructure stack. Railway will host your infrastructure so you don't have to deal with configuration, while allowing you to vertically and horizontally scale it.

By deploying HeyForm on Railway, you are one step closer to supporting a complete full-stack application with minimal burden. Host your servers, databases, AI agents, and more on Railway.
