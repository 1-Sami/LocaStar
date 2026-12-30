/*
 * The Swedish legal copy: the same three documents as legal.ts, section for
 * section, so a Swedish reader is not handed English terms to agree to.
 *
 * Both language versions count equally (owner, 2026-12-25): there is no
 * "the English version prevails" line, and none should be added. That makes
 * keeping them saying the same thing a legal matter, not a tidy one.
 *
 * Keep the two in step. A change to one is a change to make in the other in
 * the same commit — the sections are in the same order with the same slugs,
 * which is what legalDocument() and the website rely on.
 */

import { DELETE_ACCOUNT_INFO, PRIVACY_POLICY, TERMS_OF_SERVICE, type LegalDocument } from "./legal";

export const PRIVACY_POLICY_SV: LegalDocument = {
  slug: "privacy",
  title: "Integritetspolicy",
  lastUpdated: "30 december 2026",
  sections: [
    {
      title: "Vilka vi är",
      blocks: [
        {
          kind: "text",
          text: "Locastar drivs av Sadek Mirza, Stockholm, Sverige, som är personuppgiftsansvarig för de personuppgifter som beskrivs här. Du når oss på {{support}} med alla frågor om dina uppgifter.",
        },
      ],
    },
    {
      title: "Vad vi samlar in",
      blocks: [
        { kind: "text", text: "Vi samlar bara in det som appen behöver för att fungera:" },
        {
          kind: "bullets",
          items: [
            "Kontouppgifter — din e-postadress och ditt lösenord. Lösenord hashas av vår autentiseringsleverantör och syns aldrig för oss.",
            "Profiluppgifter — användarnamn, visningsnamn och profilbild.",
            "Enhetens plats — används när du söker, för att hitta platser nära dig. Dina koordinater skickas till vår server för att göra sökningen och sparas inte efteråt.",
            "Innehåll du skapar — platser och aktiviteter du lägger till (med adress, position på kartan och bilder), recensioner och betyg, bilder, listor, gilla-markeringar, sparade platser och vänkontakter.",
            "Säkerhetsuppgifter — rapporter du gör eller som gäller ditt innehåll, och varningar eller begränsningar på ditt konto, tillsammans med loggen över moderatorernas åtgärder.",
            "Tekniska felrapporter — om appen kraschar skickar den oss felet, vilken skärm det hände på, din appversion och din plattform. De innehåller inget som identifierar dig eller ditt konto, och de raderas efter 30 dagar.",
            "Feedback du skickar — om du använder Skicka feedback i appen eller på webbplatsen får vi meddelandet du skriver, kategorin du väljer, din appversion och din plattform. Du behöver ett konto för att skicka det, men det är bara för att hålla borta spam. När du skickar feedback sparas meddelandet utan ditt konto, så vi kan inte svara. För att stoppa spam sparar vi hur många meddelanden ditt konto har skickat per dag. Uppgiften raderas inom två dagar. Skriv inga personliga uppgifter i meddelandet.",
            "Besöksstatistik för webbplatsen — vi räknar besök på locastar.se med Cloudflare Web Analytics, som inte använder cookies och inte sparar din IP-adress. Vi ser bara totaler, till exempel vilka sidor som läses och vilka länder besökarna kommer från. Cloudflare sköter detta åt oss som vårt personuppgiftsbiträde.",
            "Statistik för platser — när en plats sida öppnas i appen eller på webbplatsen, eller någon trycker på vägbeskrivning, webbplats eller telefonnummer, lägger vi till ett till den dagens total för platsen. Inget om vem som gjorde det sparas: inte ditt konto, din enhet eller din IP-adress. Platsens verifierade ägare och våra administratörer kan se de här totalerna.",
          ],
        },
        {
          kind: "text",
          text: "Vi använder inga spårare för annonser, och vi säljer eller hyr aldrig ut dina personuppgifter till någon.",
        },
      ],
    },
    {
      title: "Varför vi använder dem, och med vilken rättslig grund",
      blocks: [
        {
          kind: "bullets",
          items: [
            "För att ge dig tjänsten du har bett om — skapa ditt konto, visa platser nära dig och spara dina listor och recensioner. Rättslig grund: fullgörande av avtal.",
            "För att hålla Locastar säkert — gå igenom rapporter, moderera innehåll och begränsa konton som bryter mot reglerna. Rättslig grund: vårt berättigade intresse av en säker och pålitlig tjänst.",
            "För att använda din enhets plats. Rättslig grund: ditt samtycke, som du ger genom enhetens platsbehörighet. Du kan ta tillbaka det när som helst i enhetens inställningar; då slutar sökningen nära dig att fungera, men resten av appen fungerar som vanligt.",
            "För att förstå vilka delar av webbplatsen som används, utifrån besökstotalerna ovan. Rättslig grund: vårt berättigade intresse av att förbättra webbplatsen. Inget sparas på din enhet för detta.",
            "För att visa dem som sköter en plats hur den används, utifrån de dagliga totalerna ovan. Rättslig grund: vårt berättigade intresse av att hjälpa platserna på Locastar att vara korrekta och användbara. Inget som identifierar dig ingår i totalerna.",
          ],
        },
      ],
    },
    {
      title: "Vad andra kan se",
      blocks: [
        {
          kind: "text",
          text: "Platser och aktiviteter du lägger till, dina recensioner, ditt användarnamn och din profilbild, och listor du gör offentliga syns för andra som använder Locastar. Privata aktiviteter och privata listor syns bara för dig och för dem du delar dem med. Om värden för en privat aktivitet vill det kan de inbjudna också se varandras användarnamn. En medvärd som värden utser kan se alla som är inbjudna till aktiviteten. Om någon rapporterar en privat aktivitet, eller en bild eller recension på den, kan våra moderatorer se aktiviteten, dess bilder och recensioner för att kunna hantera rapporten. I appen och på webbplatsen kan andra användare inte se din e-postadress, dina sparade platser eller vad du har gillat. Listor och recensioner kan visa hur många gilla-markeringar de har, men inte vem som har gett dem.",
        },
        {
          kind: "text",
          text: "Om du går med i en organisations konto som personal kan organisationens admin se ditt användarnamn, de ändringar du gör på organisationens platser och de rapporter du gör om dem, så att organisationen vet vilket arbete som görs i dess namn. Ingen i organisationen kan se något annat om ditt konto.",
        },
      ],
    },
    {
      title: "Var dina uppgifter lagras",
      blocks: [
        {
          kind: "text",
          text: "Dina uppgifter lagras hos Supabase på servrar i Irland (EU), inom Europeiska ekonomiska samarbetsområdet. Supabase är vårt personuppgiftsbiträde. Om support eller underhåll sker från länder utanför EES omfattas det av Europeiska kommissionens standardavtalsklausuler.",
        },
      ],
    },
    {
      title: "Hur länge vi sparar dem",
      blocks: [
        {
          kind: "text",
          text: "Vi sparar dina kontouppgifter så länge ditt konto finns. Om du raderar ditt konto raderar vi din profil, ditt användarnamn, din profilbild, dina sparade platser, gilla-markeringar, listor och vänkontakter.",
        },
        {
          kind: "text",
          text: "Det du har bidragit med till kartan finns kvar, men är inte längre kopplat till dig. Recensioner, bilder och platser du har lagt till ligger kvar i appen utan ditt namn, visas som från ett raderat konto och kan inte längre spåras till dig. Vi gör så eftersom andra förlitar sig på dem: en plats kunde annars förlora hela sin betygshistorik när en person lämnar, och appen skulle bli sämre för alla andra. Vår rättsliga grund är vårt berättigade intresse av att tjänsten ska vara korrekt och användbar.",
        },
        {
          kind: "text",
          text: "Om en recension eller bild från dig innehåller något personligt som du vill få borttaget i stället för bara bortkopplat, mejla oss på {{support}} så raderar vi det.",
        },
        {
          kind: "text",
          text: "Säkerhetsuppgifter — rapporter som har hanterats, varningar, avstängningar och loggen över moderatorernas åtgärder — sparas i upp till två år, så att vi kan tillämpa reglerna på samma sätt och hantera överklaganden. En avstängning som fortfarande gäller sparas så länge den gäller. Om du raderar ditt konto raderas dina varningar och avstängningar tillsammans med det. Hanterade rapporter och loggen finns kvar i upp till två år, men är inte längre kopplade till ditt konto.",
        },
        {
          kind: "text",
          text: "Feedback som skickas med Skicka feedback har inget konto kopplat till sig, så att radera ditt konto påverkar den inte, och vi har inget sätt att hitta den på begäran. Vi sparar den så länge den är till nytta när vi bestämmer vad vi ska bygga.",
        },
      ],
    },
    {
      title: "Dina rättigheter",
      blocks: [
        {
          kind: "text",
          text: "Enligt dataskyddsförordningen (GDPR) har du rätt att få tillgång till dina uppgifter, rätta dem, radera dem, få en kopia i ett format som kan flyttas, och invända mot eller begränsa hur vi använder dem. Du kan radera ditt konto när som helst under Inställningar, vilket tar bort dina uppgifter som beskrivs ovan. För allt annat, mejla oss på {{support}} så svarar vi inom en månad.",
        },
        {
          kind: "text",
          text: "Om du anser att vi har hanterat dina uppgifter fel kan du klaga hos Integritetsskyddsmyndigheten (IMY), imy.se.",
        },
      ],
    },
    {
      title: "Barn",
      blocks: [
        {
          kind: "text",
          text: "Locastar är inte avsett för barn under 13 år. Om du tror att ett barn har skapat ett konto, kontakta oss så tar vi bort det.",
        },
      ],
    },
    {
      title: "Ändringar i den här policyn",
      blocks: [
        {
          kind: "text",
          text: "Om vi ändrar hur vi hanterar dina uppgifter uppdaterar vi den här sidan och datumet högst upp. Om ändringen är betydande berättar vi det i appen innan den börjar gälla.",
        },
      ],
    },
  ],
};

export const TERMS_OF_SERVICE_SV: LegalDocument = {
  slug: "terms",
  title: "Användarvillkor",
  lastUpdated: "25 december 2026",
  sections: [
    {
      title: "Vem villkoren gäller med",
      blocks: [
        {
          kind: "text",
          text: "Locastar drivs av Sadek Mirza, Stockholm, Sverige, som nås på {{support}}. Genom att skapa ett konto eller använda appen godkänner du de här villkoren. Om du inte godkänner dem, använd inte Locastar.",
        },
      ],
    },
    {
      title: "Ditt konto",
      blocks: [
        {
          kind: "text",
          text: "Du behöver ett konto för att lägga till platser, skriva recensioner eller spara saker. Du måste vara minst 13 år. Håll ditt lösenord för dig själv — du ansvarar för det som händer på ditt konto. Ange en e-postadress som du faktiskt har tillgång till, eftersom det är så vi verifierar ditt konto och når dig.",
        },
      ],
    },
    {
      title: "Det du lägger upp",
      blocks: [
        {
          kind: "text",
          text: "Du äger fortfarande allt du lägger till. Genom att lägga upp det ger du oss tillstånd att visa det i Locastar så att appen kan fungera. Du kan ta bort ditt innehåll när som helst.",
        },
        { kind: "text", text: "Du ansvarar för det du lägger upp, och du lovar att inte:" },
        {
          kind: "bullets",
          items: [
            "lägga till platser som inte finns, eller medvetet placera dem på fel ställe",
            "lägga upp något hatiskt, trakasserande, hotfullt, diskriminerande eller sexuellt explicit",
            "skriva falska recensioner, eller recensioner av en plats du inte har besökt",
            "ladda upp bilder som du inte har rätt att använda, eller som visar personer som går att känna igen utan deras samtycke",
            "lägga upp någon annans privata uppgifter, eller använda Locastar för reklam, spam eller bedrägerier",
            "lägga till en privat plats eller aktivitet som är olaglig, eller som du inte har rätt att ordna",
            "agera för en organisation du inte företräder, eller ansöka om en plats eller ett evenemang som inte är ditt",
          ],
        },
      ],
    },
    {
      title: "Så fungerar modereringen",
      blocks: [
        {
          kind: "text",
          text: "Det du lägger till syns direkt — vi granskar det inte först. Alla kan rapportera innehåll, och rapporterna hanteras av våra moderatorer, som kan avfärda rapporten, ta bort innehållet, ge en varning eller begränsa kontot bakom det.",
        },
        {
          kind: "text",
          text: "En begränsning kan vara tillfällig eller permanent. När ditt konto är begränsat kan du fortfarande logga in och titta runt, men du kan inte skriva recensioner, lägga till platser, dela eller skicka förfrågningar. Varje åtgärd en moderator gör registreras. Om du tycker att ett beslut var fel, mejla {{support}} så tittar vi på det igen.",
        },
      ],
    },
    {
      title: "Organisationskonton",
      blocks: [
        {
          kind: "text",
          text: "En organisation — en kommun, en förening, ett företag — kan ha ett konto för att sköta de platser och evenemang den driver. Vi öppnar ett sådant konto först när vi, via kontaktuppgifter som vi själva tar fram, har bekräftat att de som frågar verkligen företräder organisationen, och vi flyttar en plats till kontot först när vi är säkra på att platsen är organisationens. Att en plats ligger i en kommun gör den inte till kommunens.",
        },
        {
          kind: "text",
          text: "En plats som en organisation sköter visar det. Organisationens admin och den personal den bjuder in kan hålla platsens uppgifter, bilder och evenemang uppdaterade, och se hur många som har tittat på den och bett om vägbeskrivning. De kan inte ändra, dölja eller ta bort recensioner, och de kan inte recensera de platser de sköter: det besökare skriver förblir oberoende. Den som först lade till en plats behåller äran för den.",
        },
        {
          kind: "text",
          text: "Organisationen ansvarar för det som görs i dess namn, även av dess personal, och för att ta bort personer som inte längre arbetar där. Organisationskonton är gratis under det nuvarande pilotprojektet. Om vi börjar ta betalt kommer vi överens om priset med organisationen skriftligen innan något debiteras. Vi kan stänga en organisations tillgång till dess platser om den missbrukar den — till exempel genom att ge en felaktig bild av en plats eller agera på platser som inte är dess egna. Platserna finns kvar på Locastar.",
        },
      ],
    },
    {
      title: "Korrekthet och din säkerhet",
      blocks: [
        {
          kind: "text",
          text: "Nästan allt i Locastar läggs till av andra människor, inte av oss. Vi kontrollerar inte att en plats finns, att den är öppen, att den är säker eller att den är rätt beskriven. Öppettider, adresser och betyg kan vara fel eller inaktuella.",
        },
        {
          kind: "text",
          text: "Använd ditt eget omdöme, särskilt utomhus. Att besöka en plats du hittat i Locastar är ditt eget beslut och sker på egen risk. Inget i appen är råd om huruvida en aktivitet är säker eller passar dig.",
        },
      ],
    },
    {
      title: "Vårt ansvar",
      blocks: [
        {
          kind: "text",
          text: "Vi arbetar för att Locastar ska vara tillgängligt och fungera, men vi tillhandahåller det i befintligt skick. Vi ansvarar inte för innehåll som andra användare lägger upp, för något som händer när du besöker en plats du hittat här, eller för förluster som beror på att appen inte är tillgänglig. Inget i de här villkoren begränsar ansvar som inte får begränsas enligt svensk lag, till exempel ansvar för dödsfall eller personskada som orsakats av vårdslöshet. Dina lagstadgade rättigheter som konsument påverkas inte.",
        },
      ],
    },
    {
      title: "När du slutar använda Locastar",
      blocks: [
        {
          kind: "text",
          text: "Du kan radera ditt konto när som helst under Inställningar. Vi kan stänga av eller avsluta ett konto som upprepade gånger bryter mot de här villkoren, eller när lagen kräver det.",
        },
      ],
    },
    {
      title: "Ändringar och tillämplig lag",
      blocks: [
        {
          kind: "text",
          text: "Vi kan uppdatera de här villkoren när Locastar utvecklas. Om en ändring är betydande berättar vi det i appen innan den börjar gälla. Villkoren regleras av svensk lag, och tvister avgörs av svensk domstol. Som konsument kan du också vända dig till Allmänna reklamationsnämnden (ARN), arn.se.",
        },
      ],
    },
  ],
};

export const DELETE_ACCOUNT_INFO_SV: LegalDocument = {
  slug: "delete-account",
  title: "Radera ditt konto",
  lastUpdated: "28 december 2026",
  sections: [
    {
      title: "Radera ditt Locastar-konto",
      blocks: [
        {
          kind: "text",
          text: "Du kan radera ditt Locastar-konto när som helst, i appen eller genom att mejla oss. Raderingen sker direkt och går inte att ångra. Vi mejlar dig efteråt, så att du kan kontakta oss om det inte var du.",
        },
      ],
    },
    {
      title: "Så raderar du ditt konto",
      blocks: [
        { kind: "text", text: "I appen:" },
        {
          kind: "bullets",
          items: [
            "Öppna Locastar och logga in.",
            "Gå till Profil, tryck på ditt namn högst upp och välj Inställningar.",
            "Under Integritet väljer du Radera konto, sedan Radera mitt konto, och bekräftar.",
          ],
        },
        {
          kind: "text",
          text: "Om du inte kan logga in, eller inte har appen kvar, mejla {{support}} från adressen på kontot så raderar vi det åt dig.",
        },
      ],
    },
    {
      title: "Det här raderas",
      blocks: [
        { kind: "text", text: "Det här raderas för alltid när du raderar ditt konto:" },
        {
          kind: "bullets",
          items: [
            "Ditt konto och din e-postadress.",
            "Ditt användarnamn, din profilbild, dina poäng och märken.",
            "Dina gilla-markeringar, bokmärken och listor.",
            "Det du har delat med andra.",
            "Dina vänner och väntande vänförfrågningar.",
            "Varningar och begränsningar på ditt konto.",
          ],
        },
      ],
    },
    {
      title: "Det här sparas, och varför",
      blocks: [
        {
          kind: "text",
          text: "Recensioner, bilder och platser du har lagt till finns kvar i Locastar utan ditt namn. De är inte längre kopplade till dig eller något konto, och inget på dem identifierar dig.",
        },
        {
          kind: "text",
          text: "Det är medvetet. En plats som någon har lagt till och som andra sedan har recenserat, fotograferat och sparat slutar inte finnas för att en person lämnar — att ta bort den skulle radera andras arbete också. Anonymiserade bidrag sparas så länge Locastar finns.",
        },
        {
          kind: "text",
          text: "Ett privat evenemang där du är värd lämnas över till medvärden, om det finns en. Finns ingen ställs evenemanget in och dina gäster får veta det.",
        },
        {
          kind: "text",
          text: "Rapporter du har skickat finns kvar utan ditt namn, så att de fortfarande kan hanteras. Moderatorernas uppgifter om beslut — hanterade rapporter och loggen över vad som beslutades — sparas i upp till två år och raderas sedan, så som integritetspolicyn beskriver. Inget av det är kopplat till ditt konto längre.",
        },
        {
          kind: "text",
          text: "Om du vill att något du lagt upp tas bort helt i stället för att kopplas bort, mejla {{support}} och berätta vilken recension, bild eller plats det gäller, så raderar vi det.",
        },
      ],
    },
    {
      title: "Radera vissa uppgifter utan att radera kontot",
      blocks: [
        { kind: "text", text: "Du behöver inte radera ditt konto för att ta bort sådant du lagt upp. I appen kan du:" },
        {
          kind: "bullets",
          items: [
            "Radera en recension i dess ···-meny på platsens sida.",
            "Radera en bild du lagt till på en plats i bildens ···-meny. En bild i din recension tar du bort när du redigerar recensionen.",
            "Ta bort ditt namn från en plats du lagt till med Ta bort mitt namn. Platsen finns kvar, eftersom andra har nytta av den.",
            "Ställa in ett evenemang där du är värd.",
            "Ta bort gilla-markeringar och bokmärken, och tömma eller radera dina listor.",
          ],
        },
        {
          kind: "text",
          text: "För sådant du inte kan ta bort själv, till exempel en plats du lagt till, mejla {{support}} och beskriv vad du vill få raderat.",
        },
      ],
    },
    {
      title: "Säkerhetskopior",
      blocks: [
        {
          kind: "text",
          text: "Raderade uppgifter tas bort från Locastar direkt, men kan finnas kvar en kort tid i krypterade säkerhetskopior av databasen innan de ersätts. De går inte att nå från appen och används inte till något när de väl är raderade.",
        },
      ],
    },
  ],
};

/** The document in the reader's language: Swedish for "sv", English otherwise. */
export function legalDocument(slug: LegalDocument["slug"], lang: string): LegalDocument {
  const sv = lang === "sv" || lang.startsWith("sv-");
  switch (slug) {
    case "privacy":
      return sv ? PRIVACY_POLICY_SV : PRIVACY_POLICY;
    case "terms":
      return sv ? TERMS_OF_SERVICE_SV : TERMS_OF_SERVICE;
    case "delete-account":
      return sv ? DELETE_ACCOUNT_INFO_SV : DELETE_ACCOUNT_INFO;
  }
}
