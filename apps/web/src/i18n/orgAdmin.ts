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
    createNote: 'Only after they emailed from their own domain and you confirmed it through their switchboard. Their shared mailbox signs up as an ordinary LocaStar account first — enter that username as the admin.',
    name: 'Name',
    slug: 'Address (optional)',
    kind: 'Type',
    kommun: 'Kommun',
    adminAccount: 'Admin account (username)',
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
    createNote: 'Först när de har mejlat från sin egen domän och du har bekräftat det via deras växel. Deras gemensamma brevlåda skapar först ett vanligt LocaStar-konto — ange det användarnamnet som admin.',
    name: 'Namn',
    slug: 'Adress (valfri)',
    kind: 'Typ',
    kommun: 'Kommun',
    adminAccount: 'Adminkonto (användarnamn)',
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
