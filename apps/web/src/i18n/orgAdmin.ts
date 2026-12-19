/*
 * Words for the organisation admin pages (admin/organisations). Kept apart
 * from ui.ts for the same reason as featureList.ts: two pages' worth of copy
 * that nothing else reads.
 */
import type { OrganisationKind, OrganisationPlan, OrganisationRole } from '@locastar/shared';

type Copy = {
  kicker: string;
  listTitle: string;
  listSub: string;
  all: string;
  none: string;
  loadFailed: string;
  places: string;
  members: string;
  kinds: Record<OrganisationKind, string>;
  plans: Record<OrganisationPlan, string>;
  roles: Record<OrganisationRole, string>;
  createTitle: string;
  createNote: string;
  name: string;
  slug: string;
  kind: string;
  kommun: string;
  adminAccount: string;
  email: string;
  emailHint: string;
  mailLang: string;
  mailLangs: { sv: string; en: string };
  orExisting: string;
  errNeedEmail: string;
  errEmailInvalid: string;
  errEmailExists: string;
  errSlugInvalid: string;
  createdEmailed: string;
  createdNotEmailed: string;
  detailsTitle: string;
  detailsNote: string;
  description: string;
  website: string;
  saveDetails: string;
  accountsTitle: string;
  accountsNote: string;
  activated: string;
  notActivated: string;
  lastSignIn: string;
  never: string;
  resend: string;
  doneResent: string;
  errResend: string;
  create: string;
  errName: string;
  errNoAccount: string;
  errSlugTaken: string;
  errFailed: string;
  back: string;
  publicPage: string;
  created: string;
  saved: string;
  movedN: string;
  releasedN: string;
  skippedN: string;
  planTitle: string;
  planNote: string;
  planUntil: string;
  savePlan: string;
  membersTitle: string;
  membersNote: string;
  addMember: string;
  username: string;
  role: string;
  add: string;
  end: string;
  ended: string;
  since: string;
  managedTitle: string;
  managedNone: string;
  release: string;
  releaseConfirm: string;
  assignTitle: string;
  assignNote: string;
  show: string;
  csv: string;
  takenByOther: string;
  alreadyOurs: string;
  assign: string;
  pasteTitle: string;
  pasteNote: string;
  assignPasted: string;
  kommunNone: string;
  requestsTitle: string;
  requestsNote: string;
  requestsNone: string;
  requestedBy: string;
  placeIn: string;
  orgIn: string;
  addedBy: string;
  conflictOther: (name: string) => string;
  conflictOwner: (name: string) => string;
  conflictCompeting: (n: number) => string;
  decisionNote: string;
  approve: string;
  decline: string;
  doneApproved: string;
  doneDeclined: string;
};

export const ORG_ADMIN_COPY: Record<'en' | 'sv', Copy> = {
  en: {
    requestsTitle: 'Waiting place requests',
    requestsNote: 'An organisation asked for these places from its dashboard. Check that the place really is theirs before approving — being inside a kommun does not make a place the kommun\'s.',
    requestsNone: 'No requests waiting.',
    requestedBy: 'asked by',
    placeIn: 'Place in',
    orgIn: 'organisation in',
    addedBy: 'added by',
    conflictOther: (name) => `Managed by ${name} — release it there before approving.`,
    conflictOwner: (name) => `${name} holds a verified claim on this place.`,
    conflictCompeting: (n) => (n === 1 ? 'Another organisation is asking for it too.' : `${n} other organisations are asking for it too.`),
    decisionNote: 'Note to the organisation (optional)',
    approve: 'Approve',
    decline: 'Decline',
    doneApproved: 'Approved — the place now belongs to the organisation.',
    doneDeclined: 'Declined.',
    kicker: 'ADMIN',
    listTitle: 'Organisations',
    listSub: 'Kommuner, clubs and companies that manage their own places. Free during the pilot; the plan is kept so charging later is one setting.',
    all: 'All organisations',
    none: 'No organisations yet.',
    loadFailed: 'Could not load the organisations. Nothing has changed — try again.',
    places: 'places',
    members: 'members',
    kinds: { kommun: 'Kommun', association: 'Club or association', company: 'Company', other: 'Other' },
    plans: { pilot: 'Pilot (free)', paid: 'Paid', ended: 'Ended' },
    roles: { admin: 'Admin', staff: 'Staff' },
    createTitle: 'New organisation',
    createNote: 'Only after they emailed from their own domain and you confirmed it through their switchboard. Enter their shared mailbox: LocaStar creates the account and emails it a thank-you with a link to activate it and choose a password, or to tell us if nobody there asked. You never see or set the password.',
    name: 'Name',
    slug: 'Web address (optional)',
    kind: 'Type',
    kommun: 'Kommun',
    adminAccount: 'Existing account (username)',
    email: 'Their email (a shared mailbox)',
    emailHint: 'e.g. info@ or fritid@ — not a person, so nobody leaving takes the login with them.',
    mailLang: 'Email language',
    mailLangs: { sv: 'Swedish', en: 'English' },
    orExisting: 'They already have a LocaStar account? Enter its username instead of an email.',
    errNeedEmail: 'Enter their email, or the username of an account they already have.',
    errEmailInvalid: 'That email address does not look right.',
    errEmailExists: 'That email already has a LocaStar account. Enter the account’s username instead.',
    errSlugInvalid: 'The web address can only hold a–z, 0–9 and single dashes.',
    createdEmailed: 'Organisation created. The activation email is on its way.',
    createdNotEmailed: 'Organisation created, but the email did not send. Use "Send a new link" below.',
    detailsTitle: 'Details',
    detailsNote: 'Changing the web address breaks links to the old one, including any they have shared.',
    description: 'Description',
    website: 'Website',
    saveDetails: 'Save details',
    accountsTitle: 'Sign-in',
    accountsNote: 'The address each member signs in with. Only LocaStar admins see this.',
    activated: 'Activated',
    notActivated: 'Not activated yet',
    lastSignIn: 'Last signed in',
    never: 'never',
    resend: 'Send a new link',
    doneResent: 'A new link is on its way.',
    errResend: 'The link could not be sent. Try again in a moment.',
    create: 'Create organisation',
    errName: 'Give the organisation a name.',
    errNoAccount: 'No account has that username. They need to sign up first.',
    errSlugTaken: 'Another organisation already has that address. Choose another.',
    errFailed: 'Could not save. Nothing has changed — try again.',
    back: '← All organisations',
    publicPage: 'Public page',
    created: 'Organisation created.',
    saved: 'Saved.',
    movedN: 'places moved to this organisation.',
    releasedN: 'places released.',
    skippedN: 'skipped — another organisation manages them.',
    planTitle: 'Plan',
    planNote: 'Ended: the admin keeps basic editing; staff and statistics stop. Nothing is deleted.',
    planUntil: 'Until (optional)',
    savePlan: 'Save plan',
    membersTitle: 'Members',
    membersNote: 'Admin is the shared mailbox. Staff use their own logins. Ending a membership keeps them in the history.',
    addMember: 'Add or change a member',
    username: 'Username',
    role: 'Role',
    add: 'Save member',
    end: 'End membership',
    ended: 'Ended',
    since: 'since',
    managedTitle: 'Places it manages',
    managedNone: 'No places yet. Tick them below.',
    release: 'Release ticked places',
    releaseConfirm: 'Release the ticked places from this organisation?',
    assignTitle: 'Add places from a kommun',
    assignNote: 'Send them the CSV, let them mark what is theirs, then tick those here — or paste the ids they send back below.',
    show: 'Show',
    csv: 'Download as CSV',
    takenByOther: 'another organisation',
    alreadyOurs: 'already theirs',
    assign: 'Move ticked places to this organisation',
    pasteTitle: 'Or paste ids or links',
    pasteNote: 'Any text works — every place id in it is picked out.',
    assignPasted: 'Move pasted places',
    kommunNone: 'Choose a kommun to list its places.',
  },
  sv: {
    requestsTitle: 'Väntande platsbegäranden',
    requestsNote: 'En organisation har begärt de här platserna från sin översikt. Kontrollera att platsen verkligen är deras innan du godkänner — att ligga i en kommun gör inte platsen till kommunens.',
    requestsNone: 'Inga begäranden väntar.',
    requestedBy: 'begärd av',
    placeIn: 'Plats i',
    orgIn: 'organisation i',
    addedBy: 'tillagd av',
    conflictOther: (name) => `Förvaltas av ${name} — släpp den där innan du godkänner.`,
    conflictOwner: (name) => `${name} har ett verifierat anspråk på platsen.`,
    conflictCompeting: (n) => (n === 1 ? 'En annan organisation begär den också.' : `${n} andra organisationer begär den också.`),
    decisionNote: 'Meddelande till organisationen (valfritt)',
    approve: 'Godkänn',
    decline: 'Avslå',
    doneApproved: 'Godkänd — platsen tillhör nu organisationen.',
    doneDeclined: 'Avslagen.',
    kicker: 'ADMIN',
    listTitle: 'Organisationer',
    listSub: 'Kommuner, föreningar och företag som förvaltar sina egna platser. Gratis under piloten; planen sparas så att debitering senare är en inställning.',
    all: 'Alla organisationer',
    none: 'Inga organisationer än.',
    loadFailed: 'Kunde inte hämta organisationerna. Inget har ändrats — försök igen.',
    places: 'platser',
    members: 'medlemmar',
    kinds: { kommun: 'Kommun', association: 'Förening', company: 'Företag', other: 'Annat' },
    plans: { pilot: 'Pilot (gratis)', paid: 'Betald', ended: 'Avslutad' },
    roles: { admin: 'Admin', staff: 'Personal' },
    createTitle: 'Ny organisation',
    createNote: 'Först när de har mejlat från sin egen domän och du har bekräftat det via deras växel. Ange deras gemensamma brevlåda: LocaStar skapar kontot och mejlar ett tack med en länk för att aktivera kontot och välja lösenord, eller för att höra av sig om ingen där har bett om det. Du ser eller väljer aldrig lösenordet.',
    name: 'Namn',
    slug: 'Webbadress (valfri)',
    kind: 'Typ',
    kommun: 'Kommun',
    adminAccount: 'Befintligt konto (användarnamn)',
    email: 'Deras e-post (en gemensam brevlåda)',
    emailHint: 't.ex. info@ eller fritid@ — inte en person, så att ingen tar med sig inloggningen när hen slutar.',
    mailLang: 'Mejlets språk',
    mailLangs: { sv: 'Svenska', en: 'Engelska' },
    orExisting: 'Har de redan ett LocaStar-konto? Ange dess användarnamn i stället för e-post.',
    errNeedEmail: 'Ange deras e-post, eller användarnamnet på ett konto de redan har.',
    errEmailInvalid: 'E-postadressen ser inte rätt ut.',
    errEmailExists: 'Den e-postadressen har redan ett LocaStar-konto. Ange kontots användarnamn i stället.',
    errSlugInvalid: 'Webbadressen får bara innehålla a–z, 0–9 och enstaka bindestreck.',
    createdEmailed: 'Organisationen är skapad. Aktiveringsmejlet är på väg.',
    createdNotEmailed: 'Organisationen är skapad, men mejlet gick inte iväg. Använd "Skicka en ny länk" nedan.',
    detailsTitle: 'Uppgifter',
    detailsNote: 'Ändrar du webbadressen slutar länkar till den gamla att fungera, även sådana de har delat.',
    description: 'Beskrivning',
    website: 'Webbplats',
    saveDetails: 'Spara uppgifter',
    accountsTitle: 'Inloggning',
    accountsNote: 'Adressen varje medlem loggar in med. Bara LocaStars admins ser detta.',
    activated: 'Aktiverat',
    notActivated: 'Inte aktiverat än',
    lastSignIn: 'Senast inloggad',
    never: 'aldrig',
    resend: 'Skicka en ny länk',
    doneResent: 'En ny länk är på väg.',
    errResend: 'Länken kunde inte skickas. Försök igen om en stund.',
    create: 'Skapa organisation',
    errName: 'Ge organisationen ett namn.',
    errNoAccount: 'Inget konto har det användarnamnet. De behöver registrera sig först.',
    errSlugTaken: 'En annan organisation har redan den adressen. Välj en annan.',
    errFailed: 'Kunde inte spara. Inget har ändrats — försök igen.',
    back: '← Alla organisationer',
    publicPage: 'Offentlig sida',
    created: 'Organisationen är skapad.',
    saved: 'Sparat.',
    movedN: 'platser flyttade till organisationen.',
    releasedN: 'platser släppta.',
    skippedN: 'hoppades över — en annan organisation förvaltar dem.',
    planTitle: 'Plan',
    planNote: 'Avslutad: admin behåller grundläggande redigering; personal och statistik stängs av. Inget raderas.',
    planUntil: 'Till och med (valfritt)',
    savePlan: 'Spara plan',
    membersTitle: 'Medlemmar',
    membersNote: 'Admin är den gemensamma brevlådan. Personal loggar in med egna konton. Ett avslutat medlemskap finns kvar i historiken.',
    addMember: 'Lägg till eller ändra en medlem',
    username: 'Användarnamn',
    role: 'Roll',
    add: 'Spara medlem',
    end: 'Avsluta medlemskap',
    ended: 'Avslutad',
    since: 'sedan',
    managedTitle: 'Platser den förvaltar',
    managedNone: 'Inga platser än. Bocka för dem nedan.',
    release: 'Släpp markerade platser',
    releaseConfirm: 'Släppa de markerade platserna från organisationen?',
    assignTitle: 'Lägg till platser från en kommun',
    assignNote: 'Skicka CSV-filen, låt dem markera vad som är deras och bocka sedan för dem här — eller klistra in id:na de skickar tillbaka nedan.',
    show: 'Visa',
    csv: 'Ladda ner som CSV',
    takenByOther: 'en annan organisation',
    alreadyOurs: 'redan deras',
    assign: 'Flytta markerade platser till organisationen',
    pasteTitle: 'Eller klistra in id:n eller länkar',
    pasteNote: 'Vilken text som helst fungerar — alla plats-id:n i den plockas ut.',
    assignPasted: 'Flytta inklistrade platser',
    kommunNone: 'Välj en kommun för att lista dess platser.',
  },
};
