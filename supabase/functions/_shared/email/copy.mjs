// Every word LocaStar sends to a user, in one file.
//
// English only. Supabase renders one template per kind with no notion of the
// recipient's locale, so a Swedish variant would need the send_email auth hook
// — see the note at the top of render.mjs. Until then, one language beats a
// confirm mail in Swedish sitting next to a password reset in English, which
// is what we had.
//
// `vars` are substituted by render.mjs. In the generated dashboard templates
// they arrive as Go placeholders ({{ .ConfirmationURL }}); nothing here knows
// or cares.

/**
 * Each entry:
 *   subject    the Subject line — also written into the generated file's header
 *   preheader  the inbox preview line
 *   heading    the h1
 *   body       paragraphs, in order; may contain <strong>
 *   cta        { label, href } — omit entirely for the no-button templates
 *   panel      { html, tone } callout, rendered above the CTA
 *   code       a variable holding a token to show as a code block
 *   footnote   the quiet line in the footer
 */
export const COPY = {
  confirmation: {
    subject: 'Confirm your email address',
    preheader: 'One tap and your LocaStar account is ready.',
    heading: 'Confirm your email address',
    body: [
      'You created a LocaStar account — the map of courts, trails, swim spots and festivals near you, described by the people who have actually been there.',
      'Confirm your address to finish setting up.',
    ],
    cta: { label: 'Confirm email address', href: '{actionUrl}' },
    footnote:
      'If you didn&rsquo;t create an account, ignore this email. Nothing is added to your address unless the link is clicked.',
  },

  recovery: {
    subject: 'Reset your LocaStar password',
    preheader: 'The link works once, for one hour.',
    heading: 'Reset your password',
    body: [
      'Somebody asked to reset the password for the LocaStar account on this address. Choose a new one below.',
      'The link works once and expires in an hour.',
    ],
    cta: { label: 'Choose a new password', href: '{actionUrl}' },
    footnote:
      'Didn&rsquo;t ask for this? Ignore this email — your password stays as it is, and the link expires on its own.',
  },

  email_change: {
    subject: 'Confirm your new email address',
    preheader: 'Both addresses have to confirm before the change takes effect.',
    heading: 'Confirm your new email address',
    // Rendered twice — once to the old address, once to the new, each with its
    // own token. The copy has to read correctly in both inboxes at once, which
    // is why it names both addresses and says plainly that both must confirm.
    body: [
      'You asked to move your LocaStar account from <strong>{email}</strong> to <strong>{newEmail}</strong>.',
      'Confirm from <strong>this</strong> inbox to approve the change. Both addresses have to confirm before it takes effect, so check the other one too.',
    ],
    cta: { label: 'Confirm this address', href: '{actionUrl}' },
    footnote:
      'Didn&rsquo;t ask for this? Ignore both emails and nothing changes. If you can no longer sign in, email support straight away.',
  },

  magic_link: {
    subject: 'Your LocaStar sign-in link',
    preheader: 'Signs you in on this device. Good for one hour.',
    heading: 'Your sign-in link',
    body: [
      'Use the link below to sign in to LocaStar. It works once, on the device that opens it, and expires in an hour.',
    ],
    cta: { label: 'Sign in to LocaStar', href: '{actionUrl}' },
    footnote:
      'Didn&rsquo;t ask to sign in? Ignore this email. Nobody can use the link without this inbox.',
  },

  invite: {
    subject: 'You have been invited to LocaStar',
    preheader: 'Accept the invitation to set up your account.',
    heading: 'You have been invited to LocaStar',
    body: [
      'Somebody invited you to LocaStar — the map of courts, trails, swim spots and festivals near you, described by the people who have actually been there.',
      'Accept below to pick a password and get started.',
    ],
    cta: { label: 'Accept the invitation', href: '{actionUrl}' },
    footnote:
      'Not expecting this? Ignore this email — no account is created unless the link is clicked.',
  },

  // No ConfirmationURL, no RedirectTo. Supabase gives this template a token and
  // nothing else, so the code has to be the visual centre of the message.
  reauthentication: {
    subject: 'Your LocaStar sign-in code',
    preheader: 'Enter this code to confirm it is you.',
    heading: 'Confirm it&rsquo;s you',
    body: ['Enter this code in LocaStar to continue. It expires in ten minutes.'],
    code: '{token}',
    footnote:
      'Didn&rsquo;t try to sign in? Ignore this email — the code is useless on its own, and expires by itself.',
  },

  // A notification, not a template: different config block, and nothing to
  // click. Nothing to click is correct here — the only job is to be alarming
  // to the right person.
  password_changed: {
    subject: 'Your LocaStar password was changed',
    preheader: 'If this was not you, act now — here is how.',
    heading: 'Your password was changed',
    body: [
      'The password for your LocaStar account was changed a moment ago. If that was you, there is nothing to do.',
    ],
    panel: {
      tone: 'danger',
      html:
        '<strong>If it wasn&rsquo;t you</strong> — reset your password immediately at ' +
        '<a href="{siteUrl}/auth/forgot-password">locastar.se</a>, then email ' +
        '<a href="mailto:{supportEmail}">{supportEmail}</a>. Someone else may have reached your email account.',
    },
    footnote:
      'This is a security notice. LocaStar will never email you asking for your password.',
  },

  // Not a Supabase template — sent from the delete-account edge function via
  // Brevo, and the only one with a real plain-text part. The wording carries a
  // promise the Privacy Policy depends on: contributions survive, stripped of
  // the name. Change it there first.
  account_deleted: {
    subject: 'Your LocaStar account has been deleted',
    preheader: 'What was removed, what stays, and what to do if this was not you.',
    heading: 'Your account has been deleted',
    body: [
      'Your profile, username, picture, favourites, bucket list, lists and friends are gone for good.',
      'Reviews, photos and places you added stay in the app with your name removed, so the places other people rely on keep their ratings. They can no longer be traced back to you.',
      'This cannot be undone, and we cannot restore the account.',
    ],
    panel: {
      tone: 'danger',
      html:
        '<strong>Didn&rsquo;t do this?</strong> Email ' +
        '<a href="mailto:{supportEmail}">{supportEmail}</a> straight away — someone else ' +
        'may have access to your email account.',
    },
    footnote: 'Thanks for having been part of LocaStar.',
  },

  // Sent by send-role-invitation (0169), which knows the recipient's
  // language — so, unlike the auth mails above, this one has a Swedish twin.
  // {inviter} and {name} arrive already HTML-escaped: they are usernames.
  //
  // An honour, not a chore (owner, 2026-12-19): why they were asked, in their
  // own numbers, before what the role involves. And deliberately NO button or
  // link to click. A mail saying "you have been chosen" is exactly what a
  // careful person should not click through, so it tells them to go to the app
  // or the website themselves, and says why.
  role_invitation: {
    subject: 'You’re invited to become a LocaStar Ambassador',
    preheader: '{inviter} invited you because of what you have added to LocaStar.',
    emblem: { src: 'https://locastar.se/email/ambassador-seal-v1.png', alt: 'The LocaStar Ambassador seal' },
    heading: 'You&rsquo;re invited to become a LocaStar Ambassador',
    body: [
      '{name}, what you have added to LocaStar has made the map better for everyone who uses it. That is why <strong>{inviter}</strong> has invited you to become a <strong>LocaStar Ambassador</strong>.',
      'Ambassadors are chosen by LocaStar to help keep the map right: they look after what people report and fix small problems. It is a volunteer role, not a job, and only a few people are asked.',
    ],
    numbers: { label: 'Your mark on the map', labels: ['added', 'reviews', 'in total'] },
    panel: {
      tone: 'neutral',
      html: '<strong>How to answer:</strong> open the LocaStar app and go to <strong>Profile → Notifications</strong>, or go to locastar.se yourself and sign in. The invitation is waiting there. This email has no button to press, and LocaStar will never ask you to sign in through a link in an email.',
    },
    footnote: 'If now is not the right time, just decline it there. Nothing changes, and it will not be held against you.',
  },

  role_invitation_sv: {
    subject: 'Du är inbjuden att bli LocaStar-ambassadör',
    preheader: '{inviter} bjöd in dig tack vare det du har bidragit med till LocaStar.',
    emblem: { src: 'https://locastar.se/email/ambassador-seal-v1.png', alt: 'LocaStars ambassadörssigill' },
    heading: 'Du är inbjuden att bli LocaStar-ambassadör',
    body: [
      '{name}, det du har bidragit med till LocaStar har gjort kartan bättre för alla som använder den. Därför har <strong>{inviter}</strong> bjudit in dig att bli <strong>LocaStar-ambassadör</strong>.',
      'Ambassadörer är utvalda av LocaStar för att hjälpa till att hålla kartan rätt: de tar hand om det som anmäls och rättar små fel. Det är ett ideellt uppdrag, inte ett jobb, och bara ett fåtal tillfrågas.',
    ],
    numbers: { label: 'Ditt avtryck på kartan', labels: ['tillagda', 'omdömen', 'totalt'] },
    panel: {
      tone: 'neutral',
      html: '<strong>Så svarar du:</strong> öppna LocaStar-appen och gå till <strong>Profil → Aviseringar</strong>, eller gå själv till locastar.se och logga in. Inbjudan väntar där. Det här mejlet har ingen knapp att trycka på, och LocaStar ber dig aldrig logga in via en länk i ett mejl.',
    },
    footnote: 'Passar det inte just nu kan du tacka nej där. Inget ändras, och det påverkar ingenting.',
  },
  // Sent by create-organisation-account when LocaStar opens an organisation's
  // account for it. The organisation asked for this by email first, so the
  // mail confirms a conversation rather than starting one — but it still says
  // what to do if nobody there asked, because the address could be mistyped.
  organisation_welcome: {
    subject: 'Welcome to LocaStar, {organisation}: activate your account',
    preheader: 'Choose a password to finish setting up your organisation account.',
    heading: 'Thank you for joining LocaStar',
    body: [
      'We have opened an organisation account for <strong>{organisation}</strong>, as agreed. It lets you keep your places on LocaStar up to date, add events, answer reviews and see how your places are doing.',
      'To finish, activate the account and choose a password. The account signs in with this email address, so keep it somewhere everyone who needs it can reach.',
    ],
    panel: {
      tone: 'neutral',
      html: 'Did nobody at {organisation} ask for this? Do not click the button. Email <a href="mailto:{supportEmail}">{supportEmail}</a> and we will close the account.',
    },
    cta: { label: 'Activate and choose a password', href: '{actionUrl}' },
    footnote: 'The link only works for a short while. If it has expired, email {supportEmail} and we will send a new one.',
  },
  organisation_welcome_sv: {
    subject: 'Välkommen till LocaStar, {organisation}: aktivera ert konto',
    preheader: 'Välj ett lösenord för att bli klara med organisationskontot.',
    heading: 'Tack för att ni går med i LocaStar',
    body: [
      'Vi har öppnat ett organisationskonto för <strong>{organisation}</strong>, som vi kom överens om. Med det kan ni hålla era platser på LocaStar uppdaterade, lägga till evenemang, svara på omdömen och se hur det går för era platser.',
      'Aktivera kontot och välj ett lösenord för att bli klara. Kontot loggar in med den här e-postadressen, så spara den där alla som behöver den kommer åt den.',
    ],
    panel: {
      tone: 'neutral',
      html: 'Har ingen på {organisation} bett om det här? Klicka inte på knappen. Mejla <a href="mailto:{supportEmail}">{supportEmail}</a> så stänger vi kontot.',
    },
    cta: { label: 'Aktivera och välj lösenord', href: '{actionUrl}' },
    footnote: 'Länken fungerar bara en kort stund. Har den gått ut, mejla {supportEmail} så skickar vi en ny.',
  },
};
